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
    #: whether this client can execute OpenAI-style function calls
    supports_tools: bool = False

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

    async def complete_with_tools(
        self,
        system: str,
        messages: list[dict],
        *,
        tools: Optional[list[dict]] = None,
        tool_executor=None,
        temperature: float = 0.0,
        max_tokens: int = 4096,
        json_schema: Optional[dict] = None,
        max_rounds: int = 6,
        max_tool_calls: int = 24,
    ) -> dict:
        """Return a parsed JSON dict after an OpenAI function-calling loop."""
        raise LLMError("tool calling is not supported by this LLM client")