"""Deterministic tool layer.

Pure functions over the facts engine (damage, stats, speed, legality,
counter/matchup analysis) exposed as OpenAI-style function-calling tools so the
builder/refine LLM can compute instead of guessing. No LLM/MCP dependencies.
"""
from app.tools.context import ToolContext
from app.tools.registry import (
    execute,
    get_tools,
    make_executor,
    register,
    tool_schemas,
)

# import tool modules so their @register decorators run on import
from app.tools import calc_tools  # noqa: F401,E402
from app.tools import legality_tools  # noqa: F401,E402
from app.tools import meta_tools  # noqa: F401,E402

__all__ = [
    "ToolContext",
    "execute",
    "get_tools",
    "make_executor",
    "register",
    "tool_schemas",
]