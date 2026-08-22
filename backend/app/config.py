"""Application configuration.

Everything is environment-driven so the same code works for any LLM provider
and any regulation. Provider IDs, base URLs, and models are plain config values.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
REGULATIONS_DIR = DATA_DIR / "regulations"
REFS_DIR = DATA_DIR / "refs"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="PMA_", env_file=".env", extra="ignore"
    )

    # ---- LLM (OpenAI-compatible) -------------------------------------------
    # Point at OpenCode Go/Zen, OpenAI, Ollama, OpenRouter… Use the BARE model
    # id in the HTTP API: the "opencode-go/<id>" form is only for opencode's own
    # config, the API rejects it (e.g. https://opencode.ai/zen/go/v1 + "deepseek-v4-pro").
    llm_base_url: str = "http://127.0.0.1:11434/v1"
    llm_api_key: str = ""
    llm_model: str = "deepseek-v4-pro"
    # Per-call max OUTPUT tokens. The full VGC playbook is inlined into the
    # system prompt (~8k tokens of input), which with verbose model output can
    # still push one team's response to the cap — keep this generous (16384).
    llm_max_tokens: int = 16384
    llm_temperature: float = 0.0
    # Reasoning models (e.g. DeepSeek) burn the output budget on "thinking" and
    # can then return an empty content. Options to keep the answer rich:
    #   "high" | "medium" | "low"   (reasoning_effort)
    #   "disabled"                  (turn thinking off entirely)
    # Leave empty to send nothing (provider default). Default "low" keeps a
    # little reasoning while leaving room for the actual JSON answer.
    llm_reasoning_effort: str = "low"
    # Explicitly toggle thinking mode (DeepSeek). "enabled" | "disabled".
    # DeepSeek enables thinking by default, and in thinking mode it IGNORES
    # temperature — so a nonzero PMA_LLM_TEMPERATURE only takes effect when
    # thinking is disabled (the client logs a warning otherwise).
    llm_thinking: str = "enabled"
    # OPT-IN debugging: set PMA_LLM_DUMP_DIR to a folder to persist every LLM
    # request/response to disk. Empty (default) disables dumping entirely —
    # no conversations are stored unless this flag is set.
    llm_dump_dir: str = ""
    # Deterministic tool calling (damage/legality/stats) via OpenAI function
    # calling. "enabled" lets the builder/refine LLM call the tools layer;
    # "disabled" falls back to prompt-only generation (lists inlined).
    llm_tools: str = "enabled"
    # Max tool-call rounds per generation before forcing the final JSON.
    llm_tool_rounds: int = 6
    # Hard cap on TOTAL tool calls per generation (across all rounds). The
    # model often batches many parallel calls; capping prevents the tool
    # conversation from ballooning past what the endpoint can handle.
    llm_max_tool_calls: int = 24

    # ---- Defaults for provider queries --------------------------------------
    default_regulation: str = "m-b"
    default_date_range: str = ""

    # ---- Server --------------------------------------------------------------
    cors_origins: str = "http://localhost:5173"

    @property
    def data_dir(self) -> Path:
        return DATA_DIR

    @property
    def refs_dir(self) -> Path:
        return REFS_DIR

    @property
    def regulations_dir(self) -> Path:
        return REGULATIONS_DIR

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def llm_tools_enabled(self) -> bool:
        return (self.llm_tools or "").strip().lower() in ("1", "true", "on", "enabled")


@lru_cache
def get_settings() -> Settings:
    return Settings()
