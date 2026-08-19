"""Team builder abstraction — pluggable via a registry.

Current implementations:
  * LLMTeamBuilder — LLM synthesis seeded by the deterministic counter matrix.
Future implementations (e.g. a coverage-solver) implement the same interface
and register themselves.
"""
from __future__ import annotations

import abc

from app.models.report import BuildRequest, ProposedTeam
from app.models.threat import CounterMatrix, ThreatModel


class TeamBuilder(abc.ABC):
    id: str = "base"
    name: str = "Base builder"

    @abc.abstractmethod
    async def build(
        self,
        threat_model: ThreatModel,
        counter_matrix: CounterMatrix,
        request: BuildRequest,
        progress=None,
        on_team=None,
    ) -> list[ProposedTeam]:
        ...


_BUILDERS: dict[str, type[TeamBuilder]] = {}
_INSTANCES: dict[str, TeamBuilder] = {}


def register_builder(builder_id: str, cls: type[TeamBuilder]) -> None:
    _BUILDERS[builder_id] = cls


def get_builder(builder_id: str) -> TeamBuilder:
    if not _BUILDERS:
        from .llm_builder import LLMTeamBuilder

        register_builder(LLMTeamBuilder.id, LLMTeamBuilder)
    if builder_id not in _BUILDERS:
        raise KeyError(
            f"Unknown builder '{builder_id}'. Available: {list(_BUILDERS)}"
        )
    if builder_id not in _INSTANCES:
        _INSTANCES[builder_id] = _BUILDERS[builder_id]()
    return _INSTANCES[builder_id]


def list_builders() -> list[dict]:
    if not _BUILDERS:
        from .llm_builder import LLMTeamBuilder

        register_builder(LLMTeamBuilder.id, LLMTeamBuilder)
    return [{"id": bid, "name": cls.name} for bid, cls in _BUILDERS.items()]