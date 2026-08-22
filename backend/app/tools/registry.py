"""Tool registry — deterministic tools callable by the LLM via function calling.

Tools are plain functions registered with a name, a description and a JSON
Schema for their arguments. ``execute`` runs one tool against a ``ToolContext``
and always returns a JSON-serializable value (tool errors are surfaced to the
model as ``{"error": ...}`` rather than crashing the generation loop).
"""
from __future__ import annotations

import json
import logging
import time as _time
from dataclasses import dataclass
from typing import Any, Callable

from app.tools.context import ToolContext

log = logging.getLogger("pma.tools")


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    parameters: dict
    fn: Callable[[ToolContext, dict], Any]


_TOOLS: dict[str, Tool] = {}


def register(*, name: str, description: str, parameters: dict) -> Callable:
    """Decorator that registers a function as a tool."""

    def deco(fn: Callable[[ToolContext, dict], Any]) -> Callable:
        _TOOLS[name] = Tool(
            name=name,
            description=description,
            parameters=parameters,
            fn=fn,
        )
        return fn

    return deco


def get_tools() -> list[Tool]:
    return list(_TOOLS.values())


def tool_schemas() -> list[dict]:
    """OpenAI function-calling schema list (``{type: function, ...}``)."""
    return [
        {
            "type": "function",
            "function": {
                "name": t.name,
                "description": t.description,
                "parameters": t.parameters,
            },
        }
        for t in get_tools()
    ]


def execute(ctx: ToolContext, name: str, arguments: dict | str) -> Any:
    """Run ``name`` with ``arguments`` against ``ctx``; never raises.

    Every tool call is logged (name, args, result size, elapsed) so tool
    usage is visible on the console.
    """
    tool = _TOOLS.get(name)
    if tool is None:
        log.info("tool %s MISSING (unknown tool) args=%s", name, _snip(arguments))
        return {"error": f"unknown tool '{name}'"}
    if isinstance(arguments, str):
        try:
            arguments = json.loads(arguments or "{}") if arguments.strip() else {}
        except json.JSONDecodeError:
            arguments = {}
    t0 = _time.perf_counter()
    try:
        result = tool.fn(ctx, dict(arguments or {}))
    except Exception as e:  # surface tool failures to the model as JSON
        log.warning("tool %s FAILED in %.0fms: %s | args=%s",
                    name, (_time.perf_counter() - t0) * 1000, e, _snip(arguments))
        return {"error": f"{type(e).__name__}: {e}"}
    dt_ms = (_time.perf_counter() - t0) * 1000
    try:
        size = len(json.dumps(result))
    except (TypeError, ValueError):
        size = -1
    log.info("tool %s %s -> %d bytes in %.0fms",
             name, _snip(arguments), size, dt_ms)
    return result


def _snip(value, limit: int = 200) -> str:
    try:
        s = json.dumps(value)
    except (TypeError, ValueError):
        s = str(value)
    return s if len(s) <= limit else s[:limit] + f"...({len(s) - limit} more)"


def make_executor(ctx: ToolContext) -> Callable[[str, dict], Any]:
    """Return an async ``(name, args) -> JSON-serializable`` executor bound to ctx."""
    async def _exec(name: str, arguments: dict) -> Any:
        return execute(ctx, name, arguments)

    return _exec