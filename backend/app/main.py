"""FastAPI application + routes.

Stateless by design: selections and reports live in user sessions / exported
files, nothing is persisted server-side.
"""
from __future__ import annotations

import asyncio
import json
import uuid

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.builders.base import get_builder, list_builders
from app.config import get_settings
from app.models.report import (
    AnalyzeRequest,
    BuildRequest,
    BuildResult,
    ProposedTeam,
    _default_regulation,
)
from app.providers.registry import get_provider, list_providers
from app.render.markdown import render_markdown
from app.render.pokepaste import to_pokepaste
from app.services.analysis import build_context

from app.logging_setup import configure as configure_logging

configure_logging()

app = FastAPI(title="Poke Meta Analyzer", version="0.1.0")

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ParsePasteRequest(BaseModel):
    raw: str
    source_url: str = ""


class RefineChatMessage(BaseModel):
    role: str = "user"  # "user" | "assistant"
    content: str = ""


class RefineChatRequest(BaseModel):
    regulation_id: str = Field(default_factory=_default_regulation)
    team: ProposedTeam  # current version, will be overridden on success
    messages: list[RefineChatMessage] = Field(default_factory=list)
    message: str = ""  # the user's new request


class BuildJob(BaseModel):
    analyze: AnalyzeRequest
    build: BuildRequest = BuildRequest()


# ---------------------------------------------------------------- providers
@app.get("/api/providers")
def providers():
    # expose the active (global) regulation so the frontend never hardcodes it
    reg_id = get_settings().default_regulation
    reg_name = f"Regulation {reg_id.upper()}"
    return {
        "providers": list_providers(),
        "builders": list_builders(),
        "regulation_id": reg_id,
        "regulation_name": reg_name,
    }


@app.post("/api/providers/teams")
async def provider_teams(body: AnalyzeRequest):
    provider = get_provider(body.provider)
    try:
        teams = await provider.list_top_teams(
            regulation=body.regulation_id,
            date_range=body.date_range,
            limit=body.num_teams,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"provider error: {e}")
    return {
        "provider": body.provider,
        "regulation": body.regulation_id,
        "teams": [
            {
                "name": t.name,
                "record": t.record,
                "placement": t.placement,
                "pokemon": [
                    {
                        "name": p.display_name,
                        "id": p.id,
                        "is_mega": p.is_mega,
                        "item": p.item,
                    }
                    for p in t.pokemon
                ],
                "url": t.source_url,
            }
            for t in teams
        ],
    }


@app.post("/api/providers/parse-paste")
def parse_paste(body: ParsePasteRequest):
    provider = get_provider("pokepaste")
    try:
        team = provider.parse_paste(body.raw, source_url=body.source_url)
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"parse error: {e}")
    return team.model_dump()


@app.post("/api/providers/fetch-paste")
async def fetch_paste(body: ParsePasteRequest):
    import httpx

    try:
        async with httpx.AsyncClient(follow_redirects=True, verify=False, timeout=60) as hc:
            r = await hc.get(body.raw, headers={"User-Agent": "Mozilla/5.0"})
            r.raise_for_status()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"fetch error: {e}")
    provider = get_provider("pokepaste")
    team = provider.parse_paste(r.text, source_url=body.raw)
    return team.model_dump()


# ---------------------------------------------------------------- analyze
@app.post("/api/analyze")
async def analyze(body: AnalyzeRequest):
    try:
        _, threat_model, matrix = await build_context(body)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"analyze error: {e}")
    return {
        "regulation_id": body.regulation_id,
        "threat_model": threat_model.model_dump(mode="json"),
        "counter_matrix": matrix.model_dump(mode="json"),
    }


# ---------------------------------------------------------------- build
@app.post("/api/build")
async def build(body: BuildJob):
    async def _stream():
        q: asyncio.Queue = asyncio.Queue()

        def _progress(label: str) -> None:
            # send the message as a plain string so the UI can show it directly
            q.put_nowait({"event": "progress", "data": label})

        async def _producer():
            try:
                _progress("Fetching meta teams and analyzing...")
                _, threat_model, matrix = await build_context(body.analyze)
                # milestone: analysis is ready — emit threats + counter matrix
                # immediately so the UI can render the report while teams build
                q.put_nowait(
                    {
                        "event": "analysis",
                        "data": {
                            "threat_model": threat_model.model_dump(mode="json"),
                            "counter_matrix": matrix.model_dump(mode="json"),
                        },
                    }
                )
                _progress(
                    f"Analysis done: {len(threat_model.threats)} threats, "
                    f"{len(matrix.entries)} entries in the counter matrix"
                )

                def _on_team(team_json: dict) -> None:
                    # stream each validated team as soon as it's ready
                    q.put_nowait({"event": "team", "data": team_json})

                builder = get_builder(body.build.builder_id)
                results = await builder.build(
                    threat_model, matrix, body.build, progress=_progress, on_team=_on_team
                )
                proposed = [t.model_dump(mode="json") for t in results]
                result = BuildResult(
                    report_id=uuid.uuid4().hex[:12],
                    regulation_id=body.analyze.regulation_id,
                    threat_model=threat_model,
                    counter_matrix=matrix,
                    teams=results,
                )
                result.markdown = render_markdown(result)
                q.put_nowait({"event": "result", "data": result.model_dump(mode="json")})
            except Exception as e:
                q.put_nowait({"event": "error", "data": str(e)})
            finally:
                q.put_nowait(None)  # sentinel

        task = asyncio.create_task(_producer())
        try:
            while True:
                ev = await q.get()
                if ev is None:
                    break
                yield f"data: {json.dumps(ev)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(
        _stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/report/{report_id}")
def report(report_id: str):
    # stateless: reports are delivered inline via /api/build events
    raise HTTPException(status_code=404, detail="reports are not persisted")


@app.get("/api/pokepaste")
def poke_paste(team_json: str = ""):
    from app.models.domain import Team

    team = Team.model_validate_json(team_json)
    return {"pokepaste": to_pokepaste(team)}


# ---------------------------------------------------------------- refine
@app.post("/api/refine/chat")
async def refine_chat(body: RefineChatRequest):
    """One turn of the refining chat: returns the revised (legal) team + reply.

    The returned team overrides the version sent in the request. Stateless: the
    full conversation is sent on every turn, nothing is persisted server-side.
    """
    from app.services.refine import RefineService

    try:
        team, reply = await RefineService().refine(
            body.team,
            [m.model_dump() for m in body.messages],
            body.message,
            body.regulation_id,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"refine error: {e}")
    return {"team": team.model_dump(mode="json"), "reply": reply}


@app.get("/api/health")
def health():
    return {"healthy": True, "providers": [p["id"] for p in list_providers()]}