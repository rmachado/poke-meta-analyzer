"""Provider registry — add a new provider by registering it here."""
from __future__ import annotations

from .base import MetaProvider
from .labmaus import LabMausProvider
from .pikalytics import PikalyticsProvider
from .pokepaste_provider import PokepasteProvider

_REGISTRY: dict[str, type[MetaProvider]] = {
    "labmaus": LabMausProvider,
    "pikalytics": PikalyticsProvider,
    "pokepaste": PokepasteProvider,
}

_INSTANCES: dict[str, MetaProvider] = {}


def get_provider(provider_id: str) -> MetaProvider:
    if provider_id not in _REGISTRY:
        raise KeyError(f"Unknown provider '{provider_id}'. Available: {list(_REGISTRY)}")
    if provider_id not in _INSTANCES:
        _INSTANCES[provider_id] = _REGISTRY[provider_id]()
    return _INSTANCES[provider_id]


def list_providers() -> list[dict]:
    return [{"id": pid, "name": cls.name} for pid, cls in _REGISTRY.items()]


def register_provider(provider_id: str, cls: type[MetaProvider]) -> None:
    _REGISTRY[provider_id] = cls
