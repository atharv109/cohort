"""Auth tests: real RS256 JWTs signed with a throwaway key; no DB, no network."""
import time
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

import auth

DOMAIN = "cohort.test.auth0.com"
AUDIENCE = "https://cohort-api"
ROLES_CLAIM = "https://cohort-api/roles"

_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def make_settings(**over):
    base = dict(
        auth0_domain=DOMAIN,
        auth0_audience=AUDIENCE,
        roles_claim=ROLES_CLAIM,
        auth_disabled=False,
    )
    base.update(over)
    return SimpleNamespace(**base)


def token(roles=("researcher",), exp_delta=3600, aud=AUDIENCE, iss=f"https://{DOMAIN}/", sub="auth0|u1"):
    payload = {"sub": sub, "aud": aud, "iss": iss, "exp": int(time.time()) + exp_delta}
    if roles is not None:
        payload[ROLES_CLAIM] = list(roles)
    return jwt.encode(payload, _KEY, algorithm="RS256", headers={"kid": "k1"})


class FakeJWKS:
    def get_signing_key_from_jwt(self, _tok):
        return SimpleNamespace(key=_KEY.public_key())


@pytest.fixture(autouse=True)
def patched(monkeypatch):
    monkeypatch.setattr(auth, "settings", make_settings())
    monkeypatch.setattr(auth, "_get_jwks_client", lambda: FakeJWKS())


@pytest.fixture
def client():
    app = FastAPI()

    @app.get("/me")
    def me(u=Depends(auth.current_user)):
        return u

    @app.get("/staff")
    def staff(u=Depends(auth.require_staff)):
        return u

    @app.get("/researcher")
    def researcher(u=Depends(auth.require_researcher)):
        return u

    @app.get("/device")
    def dev(p=Depends(auth.device)):
        return p

    return TestClient(app)


def bearer(t):
    return {"Authorization": f"Bearer {t}"}


def test_valid_researcher_token(client):
    r = client.get("/researcher", headers=bearer(token(["researcher"])))
    assert r.status_code == 200
    assert r.json() == {"sub": "auth0|u1", "roles": ["researcher"]}


def test_staff_on_researcher_route_is_403(client):
    assert client.get("/researcher", headers=bearer(token(["staff"]))).status_code == 403


def test_staff_on_staff_route_ok(client):
    assert client.get("/staff", headers=bearer(token(["staff"]))).status_code == 200


def test_researcher_on_staff_route_ok(client):
    assert client.get("/staff", headers=bearer(token(["researcher"]))).status_code == 200


def test_no_roles_claim_is_403_not_500(client):
    assert client.get("/staff", headers=bearer(token(None))).status_code == 403
    assert client.get("/me", headers=bearer(token(None))).json()["roles"] == []


def test_expired_is_401(client):
    assert client.get("/me", headers=bearer(token(exp_delta=-60))).status_code == 401


def test_wrong_audience_is_401(client):
    assert client.get("/me", headers=bearer(token(aud="https://other"))).status_code == 401


def test_wrong_issuer_is_401(client):
    assert client.get("/me", headers=bearer(token(iss="https://evil.example/"))).status_code == 401


def test_garbage_token_is_401(client):
    assert client.get("/me", headers=bearer("not.a.jwt")).status_code == 401


def test_missing_header_is_401(client):
    assert client.get("/me").status_code == 401


def test_non_bearer_scheme_is_401(client):
    assert client.get("/me", headers={"Authorization": "Basic abc"}).status_code == 401


def test_auth_disabled_bypass(client, monkeypatch):
    monkeypatch.setattr(auth, "settings", make_settings(auth_disabled=True))
    r = client.get("/researcher")
    assert r.status_code == 200
    assert r.json() == {"sub": "dev-user", "roles": ["researcher"]}


def test_device_known_token(client, monkeypatch):
    row = {"id": "p1", "label": "P-01", "device_token": "tok123"}
    seen = {}

    def fake_fetch_one(sql, params=None):
        seen["params"] = params
        return row if params == ("tok123",) else None

    monkeypatch.setattr(auth, "fetch_one", fake_fetch_one)
    r = client.get("/device", headers=bearer("tok123"))
    assert r.status_code == 200
    assert r.json() == row


def test_device_unknown_token_401(client, monkeypatch):
    monkeypatch.setattr(auth, "fetch_one", lambda sql, params=None: None)
    assert client.get("/device", headers=bearer("nope")).status_code == 401


def test_device_missing_header_401(client, monkeypatch):
    monkeypatch.setattr(auth, "fetch_one", lambda sql, params=None: pytest.fail("no lookup expected"))
    assert client.get("/device").status_code == 401
