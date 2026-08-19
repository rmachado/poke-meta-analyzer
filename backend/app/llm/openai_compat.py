"""OpenAI-compatible chat-completions client (covers opencode, OpenAI, etc.)."""
from __future__ import annotations

import json
import logging
import time
from typing import Optional

import httpx

from app.config import get_settings
from app.llm.base import LLMClient, LLMError

log = logging.getLogger("pma.llm")


class OpenAICompatClient(LLMClient):
    id = "openai-compatible"

    def __init__(
        self,
        base_url: str | None = None,
        api_key: str | None = None,
        model: str | None = None,
    ):
        s = get_settings()
        self.base_url = (base_url or s.llm_base_url).rstrip("/")
        self.api_key = api_key if api_key is not None else s.llm_api_key
        self.model = model or s.llm_model
        if not self.base_url.endswith("/chat/completions"):
            self.chat_endpoint = self.base_url + "/chat/completions"
        else:
            self.chat_endpoint = self.base_url

    async def complete(
        self,
        system: str,
        messages: list[dict],
        *,
        temperature: float = 0.0,
        max_tokens: int | None = None,
        json_schema: Optional[dict] = None,
        attempts: int = 3,
    ) -> dict:
        s = get_settings()
        if max_tokens is None:
            max_tokens = int(s.llm_max_tokens)
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        convo = [{"role": "system", "content": system}] + list(messages)

        def _payload() -> dict:
            payload: dict = {
                "model": self.model,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "messages": convo,
            }
            if json_schema is not None:
                # prefer structured output if the endpoint supports it; else ask
                # the model to emit pure JSON.
                payload["response_format"] = {"type": "json_object"}
                payload["json_schema"] = json_schema
            return payload

        last_content = ""
        for attempt in range(attempts):
            t0 = time.perf_counter()
            log.info(
                "chat.completions attempt %d/%d: model=%s max_tokens=%d messages=%d",
                attempt + 1, attempts, self.model, max_tokens, len(convo),
            )
            try:
                async with httpx.AsyncClient(verify=False, timeout=180.0) as hc:
                    r = await hc.post(self.chat_endpoint, json=_payload(), headers=headers)
                    r.raise_for_status()
                    status = r.status_code
                    data = r.json()
            except httpx.HTTPStatusError as e:
                raise LLMError(f"LLM HTTP {e.response.status_code}: {e.response.text[:400]}") from e
            except httpx.HTTPError as e:
                raise LLMError(f"LLM request failed: {e}") from e
            dt = time.perf_counter() - t0
            usage = data.get("usage") or {}
            log.info(
                "chat.completions responded in %.1fs (http %d, tokens in=%s out=%s total=%s)",
                dt, status,
                usage.get("prompt_tokens", "?"),
                usage.get("completion_tokens", "?"),
                usage.get("total_tokens", "?"),
            )

            content = self._extract_text(data)
            if content is None:
                if attempt + 1 >= attempts:
                    raise LLMError(f"Empty or unparsable LLM response: {str(data)[:300]}")
                convo = convo + [
                    {
                        "role": "user",
                        "content": (
                            "Your previous response contained no usable text. "
                            "Re-emit the ENTIRE JSON object now, complete and valid."
                        ),
                    }
                ]
                continue

            if content.startswith("```"):
                content = content.strip("`")
                if content.startswith("json"):
                    content = content[4:]
            last_content = content
            try:
                return json.loads(content)
            except json.JSONDecodeError as e:
                if attempt + 1 >= attempts:
                    raise LLMError(
                        f"LLM returned invalid JSON after {attempts} attempts: {content[:300]}"
                    ) from e
                convo = convo + [
                    {"role": "assistant", "content": content},
                    {
                        "role": "user",
                        "content": (
                            "Your previous response was not valid JSON "
                            f"(truncated or malformed). Re-emit the ENTIRE JSON "
                            "object again, complete and valid, with no commentary."
                        ),
                    },
                ]

    @staticmethod
    def _extract_text(data: dict) -> str | None:
        """Pull the assistant text out of a chat-completions response.

        Tolerates the plain string form, OpenAI content-block lists, and
        empty/null content (returned as None so the caller can retry).
        """
        try:
            msg = data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError):
            return None
        content = msg.get("content")
        if content is None:
            return None
        if isinstance(content, list):
            parts = []
            for block in content:
                if isinstance(block, dict):
                    if block.get("type") in ("text", "output_text"):
                        parts.append(block.get("text", ""))
                elif isinstance(block, str):
                    parts.append(block)
            content = "".join(parts)
        if not isinstance(content, str) or not content.strip():
            return None
        return content.strip()


def get_llm_client() -> LLMClient:
    s = get_settings()
    # registry hook: for now only the OpenAI-compatible client exists.
    return OpenAICompatClient(
        base_url=s.llm_base_url, api_key=s.llm_api_key, model=s.llm_model
    )