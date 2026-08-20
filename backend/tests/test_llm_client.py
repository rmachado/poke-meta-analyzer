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
            self.status_code = 200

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


def test_reasoning_effort_sent(monkeypatch):
    c, calls = _make_client(
        monkeypatch, [{"choices": [{"message": {"content": "{}"}}]}]
    )
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}])
    asyncio.run(go())
    s = get_settings()
    thinking = (s.llm_thinking or "").strip().lower()
    enabled = thinking not in ("0", "false", "off", "disabled")
    assert calls[0]["thinking"] == {"type": "enabled" if enabled else "disabled"}
    effort = (s.llm_reasoning_effort or "").strip().lower()
    if enabled and effort and effort != "disabled":
        assert calls[0]["reasoning_effort"] == effort
    else:
        assert "reasoning_effort" not in calls[0]


def test_retries_on_length_truncation_with_targeted_prompt(monkeypatch):
    # when reasoning burns max_tokens and the response is cut off
    # (finish_reason == "length", empty content), retry with a message that
    # tells the model to prioritize the JSON over prose/thinking
    truncated = {
        "choices": [{"message": {"content": None}, "finish_reason": "length"}]
    }
    valid = {"choices": [{"message": {"content": '{"teams": []}'}}]}
    c, calls = _make_client(monkeypatch, [truncated, valid])
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}])
    result = asyncio.run(go())
    assert result == {"teams": []}
    assert len(calls) == 2
    assert "token limit" in calls[1]["messages"][-1]["content"]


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


def test_retries_on_empty_content(monkeypatch):
    empty = {"choices": [{"message": {"content": None}}]}
    valid = {"choices": [{"message": {"content": '{"teams": []}'}}]}
    c, calls = _make_client(monkeypatch, [empty, valid])
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}])
    result = asyncio.run(go())
    assert result == {"teams": []}
    assert len(calls) == 2


def test_parses_content_block_list(monkeypatch):
    blocks = {
        "choices": [
            {"message": {"content": [{"type": "text", "text": '{"ok": '}, {"type": "text", "text": "true}"}]}}
        ]
    }
    c, calls = _make_client(monkeypatch, [blocks])
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}])
    assert asyncio.run(go()) == {"ok": True}


def test_rails_on_persistent_empty_content(monkeypatch):
    empty = {"choices": [{"message": {"content": None}}]}
    c, calls = _make_client(
        monkeypatch, [empty, empty, empty]
    )
    import asyncio

    async def go():
        return await c.complete("sys", [{"role": "user", "content": "u"}], attempts=3)
    try:
        asyncio.run(go())
        raise AssertionError("expected LLMError")
    except LLMError as e:
        assert "Empty or unparsable" in str(e)
    assert len(calls) == 3


def test_dump_is_noop_without_flag(monkeypatch):
    # regression: dumps used to be written to backend/.pma_llm_dumps by default.
    # They must only be stored when PMA_LLM_DUMP_DIR is set.
    from app.config import BASE_DIR

    c, _ = _make_client(
        monkeypatch, [{"choices": [{"message": {"content": "{}"}}]}]
    )
    c.dump_dir = ""  # flag absent
    c._dump("chat_test", 1, {"a": 1}, {"b": 2}, "hi")
    assert not (BASE_DIR.parent / ".pma_llm_dumps").exists()


def test_dump_writes_when_flag_set(monkeypatch, tmp_path):
    c, _ = _make_client(
        monkeypatch, [{"choices": [{"message": {"content": "{}"}}]}]
    )
    c.dump_dir = str(tmp_path)  # PMA_LLM_DUMP_DIR set
    c._dump("chat_test", 1, {"a": 1}, {"b": 2}, "hi")
    files = sorted(tmp_path.iterdir())
    assert len(files) == 3  # .req.json + .resp.json + .txt
    assert "chat_test" in files[0].name
    assert '"a": 1' in files[0].read_text()


def test_complete_respects_dump_flag(monkeypatch, tmp_path):
    import asyncio

    async def go(c):
        return await c.complete("sys", [{"role": "user", "content": "u"}])

    # flag off: no files anywhere
    c, _ = _make_client(
        monkeypatch, [{"choices": [{"message": {"content": "{}"}}]}]
    )
    c.dump_dir = ""
    asyncio.run(go(c))
    assert list(tmp_path.iterdir()) == []

    # flag on: request/response persisted
    c2, _ = _make_client(
        monkeypatch, [{"choices": [{"message": {"content": "{}"}}]}]
    )
    c2.dump_dir = str(tmp_path)
    asyncio.run(go(c2))
    assert len(list(tmp_path.iterdir())) >= 2