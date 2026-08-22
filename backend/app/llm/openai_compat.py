"""OpenAI-compatible chat-completions client (covers opencode, OpenAI, etc.)."""
from __future__ import annotations

import asyncio
import json
import logging
import random
import time
from pathlib import Path
from typing import Optional

import httpx

from app.config import get_settings
from app.llm.base import LLMClient, LLMError

log = logging.getLogger("pma.llm")


class OpenAICompatClient(LLMClient):
    id = "openai-compatible"
    supports_tools = True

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
        self.dump_dir = s.llm_dump_dir
        if not self.base_url.endswith("/chat/completions"):
            self.chat_endpoint = self.base_url + "/chat/completions"
        else:
            self.chat_endpoint = self.base_url

    def _tag(self) -> str:
        if "/" in self.base_url:
            return f"chat_{self.base_url.split('/')[-2]}"
        return "chat_endpoint"

    def _payload(
        self,
        convo: list[dict],
        *,
        temperature: float = 0.0,
        max_tokens: int | None = None,
        json_schema: Optional[dict] = None,
        tools: Optional[list[dict]] = None,
    ) -> dict:
        s = get_settings()
        if max_tokens is None:
            max_tokens = int(s.llm_max_tokens)
        payload: dict = {
            "model": self.model,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "messages": convo,
        }
        # Reasoning models (DeepSeek et al.) count "thinking" toward the same
        # output budget and can return empty content after burning it all.
        # Thinking is toggled explicitly; reasoning_effort only applies when
        # thinking is on.
        thinking = (s.llm_thinking or "").strip().lower()
        if thinking in ("1", "true", "on", "enabled"):
            thinking = "enabled"
        elif thinking in ("0", "false", "off", "disabled"):
            thinking = "disabled"
        else:
            thinking = "enabled"  # DeepSeek's default
        payload["thinking"] = {"type": thinking}
        thinking_enabled = thinking == "enabled"
        effort = (s.llm_reasoning_effort or "").strip().lower()
        if thinking_enabled and effort and effort != "disabled":
            payload["reasoning_effort"] = effort
        if thinking_enabled and temperature != 0.0:
            # DeepSeek ignores temperature in thinking mode; warn so the
            # user knows their diversity setting is having no effect.
            log.warning(
                "temperature=%.2f ignored: DeepSeek ignores temperature in "
                "thinking mode (PMA_LLM_THINKING=%s). Diversity must come "
                "from per-slot archetypes / composition dedup.",
                temperature, thinking,
            )
        if json_schema is not None:
            # prefer structured output if the endpoint supports it; else ask
            # the model to emit pure JSON.
            payload["response_format"] = {"type": "json_object"}
            payload["json_schema"] = json_schema
        if tools is not None:
            payload["tools"] = tools
        return payload

    async def _post(
        self, payload: dict, tag: str, attempt: int, http_retries: int = 2
    ) -> dict:
        """One chat.completions HTTP call; returns the parsed response dict.

        Transient failures (HTTP 5xx and transport/timeout errors) are retried
        with short backoff — the proxy occasionally 500s on tool-round requests.
        """
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        log.info(
            "chat.completions call %d: model=%s max_tokens=%d messages=%d",
            attempt, self.model, payload.get("max_tokens"),
            len(payload.get("messages", [])),
        )
        t0 = time.perf_counter()
        last_error: Optional[Exception] = None
        for rtry in range(http_retries + 1):
            try:
                async with httpx.AsyncClient(verify=False, timeout=180.0) as hc:
                    r = await hc.post(self.chat_endpoint, json=payload, headers=headers)
                    r.raise_for_status()
                    status = r.status_code
                    data = r.json()
                last_error = None
                break
            except httpx.HTTPStatusError as e:
                last_error = e
                if e.response.status_code < 500 or rtry >= http_retries:
                    raise LLMError(
                        f"LLM HTTP {e.response.status_code}: {e.response.text[:400]}"
                    ) from e
                log.warning("LLM HTTP %d; retrying (%d/%d)",
                            e.response.status_code, rtry + 1, http_retries)
            except httpx.HTTPError as e:
                last_error = e
                if rtry >= http_retries:
                    raise LLMError(f"LLM request failed: {e}") from e
                log.warning("LLM request error (%s); retrying (%d/%d)",
                            type(e).__name__, rtry + 1, http_retries)
            if rtry < http_retries:
                await asyncio.sleep(0.5 + rtry + random.random() * 0.5)
        assert last_error is None, last_error  # pragma: no cover
        dt = time.perf_counter() - t0
        usage = data.get("usage") or {}
        content_raw = self._extract_text(data)
        self._dump(tag, attempt + 1, payload, data, content_raw)
        log.info(
            "chat.completions responded in %.1fs (http %d, tokens in=%s out=%s total=%s)",
            dt, status,
            usage.get("prompt_tokens", "?"),
            usage.get("completion_tokens", "?"),
            usage.get("total_tokens", "?"),
        )
        return data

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
        convo = [{"role": "system", "content": system}] + list(messages)
        tag = self._tag()
        last_content = ""
        for attempt in range(attempts):
            payload = self._payload(
                convo, temperature=temperature, max_tokens=max_tokens,
                json_schema=json_schema,
            )
            data = await self._post(payload, tag, attempt)
            content_raw = self._extract_text(data)
            try:
                finish_reason = data["choices"][0].get("finish_reason")
            except (KeyError, IndexError, TypeError):
                finish_reason = None

            content = content_raw
            if content is None:
                if attempt + 1 >= attempts:
                    raise LLMError(f"Empty or unparsable LLM response: {str(data)[:300]}")
                if finish_reason == "length":
                    # Reasoning models burn max_tokens on "thinking" and can hit
                    # the cap before emitting the final answer. Retry with a
                    # message that tells the model to prioritize the JSON over
                    # prose/thinking so the answer isn't truncated.
                    convo = convo + [
                        {
                            "role": "user",
                            "content": (
                                "Your previous response hit the output token limit "
                                "before finishing. Re-emit the ENTIRE JSON object "
                                "now, complete and valid. Prioritize the JSON — "
                                "keep any reasoning extremely brief."
                            ),
                        }
                    ]
                else:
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
        return last_content  # pragma: no cover - defensive

    async def complete_with_tools(
        self,
        system: str,
        messages: list[dict],
        *,
        tools: list[dict],
        tool_executor,
        temperature: float = 0.0,
        max_tokens: int | None = None,
        json_schema: Optional[dict] = None,
        max_rounds: int = 6,
        max_tool_calls: int = 24,
    ) -> dict:
        """Chat completion with an OpenAI function-calling loop.

        ``tools`` is the OpenAI function schema list. ``tool_executor`` is an
        ``async (name, args) -> JSON-serializable`` callable that runs a tool.
        The loop sends rounds WITHOUT ``response_format`` (structuring output on
        a tool round suppresses tool usage on this endpoint); once the model
        stops emitting ``tool_calls`` — or the total tool-call budget
        (``max_tool_calls``) or round budget (``max_rounds``) is exhausted — a
        finalize round with ``json_schema`` is issued so the final JSON is
        structured. The budgets bound how large the tool conversation can grow.
        """
        convo = [{"role": "system", "content": system}] + list(messages)
        tag = self._tag()
        finalize_nudge = {
            "role": "user",
            "content": (
                "Tool calls are done. Emit the ENTIRE JSON object now, complete "
                "and valid, strictly matching the required schema. No markdown "
                "fences, no commentary."
            ),
        }
        last_data: Optional[dict] = None
        total_calls = 0
        model_done = False
        for round_idx in range(max_rounds):
            payload = self._payload(
                convo, temperature=temperature, max_tokens=max_tokens,
                json_schema=None, tools=tools,
            )
            data = await self._post(payload, tag, round_idx)
            last_data = data
            msg = self._extract_message(data)
            tcs = msg.get("tool_calls")
            if not tcs:
                model_done = True
                break
            convo.append(
                {"role": "assistant", "content": msg.get("content") or None, "tool_calls": tcs}
            )
            for tc in tcs:
                fn = tc.get("function", {}).get("name", "")
                try:
                    args = json.loads(tc.get("function", {}).get("arguments") or "{}")
                except (KeyError, TypeError, json.JSONDecodeError):
                    args = {}
                result = await tool_executor(fn, args)
                convo.append(
                    {
                        "role": "tool",
                        "tool_call_id": tc.get("id"),
                        "name": fn,
                        "content": json.dumps(result),
                    }
                )
            total_calls += len(tcs)
            if total_calls >= max_tool_calls:
                log.info("tool budget reached (%d calls); forcing finalize", total_calls)
                break

        content = self._extract_text(last_data or {})
        if not model_done or json_schema is not None:
            # the loop was interrupted by the round/call budget (the model still
            # wanted more tools) OR we want structured output — run one finalize
            # round WITHOUT tools to force the final JSON.
            convo = convo + [finalize_nudge]
            payload = self._payload(
                convo, temperature=temperature, max_tokens=max_tokens,
                json_schema=json_schema, tools=None,
            )
            data = await self._post(payload, tag, max_rounds)
            content = self._extract_text(data)

        if not content:
            raise LLMError("Empty or unparsable LLM response after tool calls")
        content = content.strip()
        if content.startswith("```"):
            content = content.strip("`")
            if content.startswith("json"):
                content = content[4:]
        try:
            return json.loads(content)
        except json.JSONDecodeError as e:
            raise LLMError(
                f"LLM returned invalid JSON after tool calls: {content[:300]}"
            ) from e

    def _dump(
        self,
        tag: str,
        attempt: int,
        payload: dict,
        response: dict | None,
        content: str | None,
    ) -> None:
        """Write the request/response to disk for debugging oversized outputs.

        Opt-in: only persists when PMA_LLM_DUMP_DIR is set. Without the flag
        this is a no-op so no conversations are stored by default.
        """
        if not (self.dump_dir or "").strip():
            return
        directory = Path(self.dump_dir.strip())
        d = Path(directory)
        d.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        base = d / f"llm_{stamp}_{tag}_a{attempt}"
        try:
            (base.with_suffix(".req.json")).write_text(
                json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8"
            )
            if response is not None:
                (base.with_suffix(".resp.json")).write_text(
                    json.dumps(response, indent=2, ensure_ascii=False), encoding="utf-8"
                )
            if content is not None:
                (base.with_suffix(".txt")).write_text(content, encoding="utf-8")
            log.info("dumped LLM %s attempt %d -> %s", tag, attempt, base)
        except OSError as e:  # pragma: no cover
            log.warning("failed to dump LLM %s: %s", tag, e)

    @staticmethod
    def _extract_message(data: dict) -> dict:
        try:
            return data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError):
            return {}

    @staticmethod
    def _extract_text(data: dict) -> str | None:
        """Pull the assistant text out of a chat-completions response.

        Tolerates the plain string form, OpenAI content-block lists, and
        empty/null content (returned as None so the caller can retry).
        """
        msg = OpenAICompatClient._extract_message(data)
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