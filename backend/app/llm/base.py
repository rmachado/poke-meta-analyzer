"""LLM client abstraction.

A single OpenAI-compatible client covers OpenAI, Anthropic (OpenAI-compat
endpoint), your opencode subscription (Zen/Go), Ollama, OpenRouter, etc.
Just configure PMA_LLM_BASE_URL / PMA_LLM_API_KEY / PMA_LLM_MODEL.
"""
from __future__ import annotations

import abc
from typing import Optional


class LLMError(Exception):
    pass


class LLMClient(abc.ABC):
    id: str = "base"

    @abc.abstractmethod
    async def complete(
        self,
        system: str,
        messages: list[dict],
        *,
        temperature: float = 0.0,
        max_tokens: int = 4096,
        json_schema: Optional[dict] = None,
    ) -> dict:
        """Return a parsed JSON dict (or raise LLMError)."""