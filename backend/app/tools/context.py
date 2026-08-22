"""Tool execution context — deterministic reference data seeded per build.

A fresh ``ToolContext`` is created for each LLM generation/repair so the tools
that depend on the current metagame (``matchup_profile``, ``find_counters``)
can resolve threat sets without the model having to pass full sets.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from app.engine.legality import LegalValidator
from app.models.threat import ThreatModel
from app.refs.store import RefStore, get_store


@dataclass
class ToolContext:
    regulation_id: str = ""
    threat_model: Optional[ThreatModel] = None
    store: RefStore = field(default_factory=get_store)
    _validator: Optional[LegalValidator] = field(default=None, repr=False)

    @property
    def validator(self) -> LegalValidator:
        if self._validator is None:
            self._validator = LegalValidator(self.regulation_id)
        return self._validator