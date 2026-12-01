"""Bounded outbound delivery for HILAL automation events.

n8n receives notification payloads only. It is never given an API credential or
endpoint that can approve, reject, prescribe, relax constraints, or verify a
professional identity.
"""

from __future__ import annotations

import json
import os
import secrets
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any


MAX_PROVIDER_RESPONSE_BYTES = 100_000


def webhook_configured(env_key: str) -> bool:
    return bool(os.getenv(env_key, "").strip())


def public_app_url(path: str) -> str:
    base = os.getenv("HILAL_PUBLIC_APP_URL", "").strip().rstrip("/")
    normalised = path if path.startswith("/") else f"/{path}"
    return f"{base}{normalised}" if base else normalised


def dispatch_webhook(
    env_key: str,
    *,
    event: str,
    payload: dict[str, Any],
    demo_mode: bool,
    idempotency_key: str,
    timeout: float = 12,
) -> dict[str, Any]:
    """Deliver a non-authoritative event and return sanitised provider metadata."""
    webhook_url = os.getenv(env_key, "").strip()
    if not webhook_url:
        return {
            "configured": False,
            "delivered": False,
            "status": "NOT_CONFIGURED",
            "event": event,
            "idempotency_key": idempotency_key,
        }

    event_id = secrets.token_urlsafe(12)
    occurred_at = datetime.now(timezone.utc).isoformat()
    envelope = {
        "schema": "hilal.automation.v1",
        "event": event,
        "event_id": event_id,
        "idempotency_key": idempotency_key,
        "occurred_at": occurred_at,
        "demo_mode": demo_mode,
        "payload": payload,
        "authority": {
            "notification_only": True,
            "can_make_clinical_decision": False,
            "can_change_prescription": False,
        },
    }
    headers = {"Content-Type": "application/json"}
    webhook_key = os.getenv("HILAL_N8N_WEBHOOK_KEY", "").strip()
    if webhook_key:
        headers["Authorization"] = f"Bearer {webhook_key}"
    request = urllib.request.Request(
        webhook_url,
        data=json.dumps(envelope).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(MAX_PROVIDER_RESPONSE_BYTES + 1)
            if len(raw) > MAX_PROVIDER_RESPONSE_BYTES:
                raise ValueError("automation provider response is too large")
            provider_message_id = None
            if raw:
                try:
                    decoded = json.loads(raw)
                    if isinstance(decoded, dict):
                        provider_message_id = decoded.get("provider_message_id") or decoded.get(
                            "message_id"
                        )
                except (json.JSONDecodeError, UnicodeDecodeError):
                    pass
            return {
                "configured": True,
                "delivered": True,
                "status": "DELIVERED",
                "event": event,
                "event_id": event_id,
                "idempotency_key": idempotency_key,
                "provider_status": response.status,
                "provider_message_id": provider_message_id,
                "delivered_at": occurred_at,
            }
    except (urllib.error.URLError, TimeoutError, ValueError, OSError):
        return {
            "configured": True,
            "delivered": False,
            "status": "DELIVERY_FAILED",
            "event": event,
            "event_id": event_id,
            "idempotency_key": idempotency_key,
        }
