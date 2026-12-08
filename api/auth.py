"""Auth0 JWT verification + device-token lookup, as FastAPI dependencies.

Test seams: monkeypatch `auth.settings`, `auth._get_jwks_client` (JWKS key
lookup) and `auth.fetch_one` (participant lookup for `device`).
"""
import jwt
from fastapi import Depends, HTTPException, Request
from jwt import PyJWKClient

from config import settings
from db import fetch_one

_jwks_client: PyJWKClient | None = None
_jwks_domain: str | None = None


def _get_jwks_client() -> PyJWKClient:
    """Module-level cached JWKS client, built lazily from the current domain."""
    global _jwks_client, _jwks_domain
    domain = settings.auth0_domain
    if _jwks_client is None or _jwks_domain != domain:
        _jwks_client = PyJWKClient(f"https://{domain}/.well-known/jwks.json", cache_keys=True)
        _jwks_domain = domain
    return _jwks_client


def _bearer(request: Request) -> str:
    header = request.headers.get("Authorization", "")
    scheme, _, value = header.partition(" ")
    if scheme.lower() != "bearer" or not value.strip():
        raise HTTPException(401, "Missing bearer token", headers={"WWW-Authenticate": "Bearer"})
    return value.strip()


def current_user(request: Request) -> dict:
    if settings.auth_disabled:
        return {"sub": "dev-user", "roles": ["researcher"]}
    tok = _bearer(request)
    try:
        key = _get_jwks_client().get_signing_key_from_jwt(tok).key
        claims = jwt.decode(
            tok,
            key,
            algorithms=["RS256"],
            audience=settings.auth0_audience,
            issuer=f"https://{settings.auth0_domain}/",
        )
    except jwt.PyJWTError as e:
        raise HTTPException(401, f"Invalid token: {e}", headers={"WWW-Authenticate": "Bearer"})
    return {"sub": claims.get("sub", ""), "roles": list(claims.get(settings.roles_claim) or [])}


def require_staff(user: dict = Depends(current_user)) -> dict:
    if not {"researcher", "staff"} & set(user["roles"]):
        raise HTTPException(403, "Staff or researcher role required")
    return user


def require_researcher(user: dict = Depends(current_user)) -> dict:
    if "researcher" not in user["roles"]:
        raise HTTPException(403, "Researcher role required")
    return user


def device(request: Request) -> dict:
    """Bearer device_token -> participants row (dict); 401 if unknown."""
    tok = _bearer(request)
    row = fetch_one("SELECT * FROM participants WHERE device_token = %s", (tok,))
    if not row:
        raise HTTPException(401, "Unknown device token", headers={"WWW-Authenticate": "Bearer"})
    return row
