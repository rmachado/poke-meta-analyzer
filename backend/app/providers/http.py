"""Shared async HTTP client helpers."""
from __future__ import annotations

import httpx


def client(*, verify: bool = False) -> httpx.AsyncClient:
    """Create a shared async client for public read-only endpoints.

    ``verify=False`` because several dev environments have an incomplete CA
    store; these endpoints are public and read-only.
    """
    return httpx.AsyncClient(
        follow_redirects=True,
        verify=verify,
        timeout=httpx.Timeout(60.0),
    )
