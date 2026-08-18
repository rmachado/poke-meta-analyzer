import json

import httpx

from app.config import get_settings
from app.llm.base import LLMError
from app.llm.openai_compat import OpenAICompatClient


def _make_client(monkeypatch, responses):
    calls = []

    class FakeResponse:
        def __init__(self, payload):
            self._payload = payload

        def raise_for_status(self):
            pass

        def json(self):
            return self._payload

    class FakeAsyncClient:
        def __init__(self, **kw):
            self.post_calls = calls

        async def post(self, *a, **kw):
            self.post_calls.append(kw["json"])
            return FakeResponse(responses.pop(0))

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            pass

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)
    return OpenAICompatClient(base_url="http://x/v1", api_key="k", model="m"), calls


def test_complete_strips_markdown_fences(monkeypatch):
    c, calls = _make_client(
        monkeypatch,
        [{"choices": [{"message": {"content": '```json\n{"a": 1}\n```'}}]}],
    )
    result = None
    import asyncio

    async def go():
        nonlocal result
        result = await c.complete("sys", [{"role": "user", "content": "u"}])
    asyncio.run(go())
    assert result == {"a": 1}


def test_max_tokens_defaults_to_settings(monkeypatch):
    c, calls = _make_client(
        monkeypatch,
        [{"choices": [{"message": {"content": '{}'}}]}],
    )
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}])
    asyncio.run(go())
    assert calls[0]["max_tokens"] == int(get_settings().llm_max_tokens)


def test_max_tokens_explicit_override(monkeypatch):
    c, calls = _make_client(
        monkeypatch,
        [{"choices": [{"message": {"content": '{}'}}]}],
    )
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}], max_tokens=123)
    asyncio.run(go())
    assert calls[0]["max_tokens"] == 123


def test_retries_after_invalid_json(monkeypatch):
    first = '{"teams": [{"title": "Sandstorm Bulwark", "pokemon": ['
    second = '{"teams": [{"title": "Sandstorm Bulwark"}]}'
    c, calls = _make_client(
        monkeypatch,
        [
            {"choices": [{"message": {"content": first}}]},  # truncated -> invalid
            {"choices": [{"message": {"content": second}}]},
        ],
    )
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}])
    result = asyncio.run(go())
    assert result == {"teams": [{"title": "Sandstorm Bulwark"}]}
    assert len(calls) == 2
    # second attempt appended the assistant content + a correction prompt
    assert calls[1]["messages"][-1]["role"] == "user"
    assert "valid JSON" in calls[1]["messages"][-1]["content"]


def test_fails_after_all_attempts(monkeypatch):
    bad = '{"teams": ['
    c, calls = _make_client(
        monkeypatch,
        [
            {"choices": [{"message": {"content": bad}}]},
            {"choices": [{"message": {"content": bad}}]},
            {"choices": [{"message": {"content": bad}}]},
        ],
    )
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}], attempts=3)
    try:
        asyncio.run(go())
        raise AssertionError("expected LLMError")
    except LLMError:
        pass
    assert len(calls) == 3