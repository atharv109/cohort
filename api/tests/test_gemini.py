import json
import logging

import pytest

import gemini
from gemini import CHECK_TYPES


@pytest.fixture(autouse=True)
def _reset(monkeypatch):
    gemini._checkin_cache.clear()
    monkeypatch.setattr(gemini.settings, "gemini_api_key", "test-key", raising=False)


def _no_key(monkeypatch):
    monkeypatch.setattr(gemini.settings, "gemini_api_key", "")

    def boom(*a, **k):
        raise AssertionError("must not call model")

    monkeypatch.setattr(gemini, "_generate", boom)


def test_fallback_assumptions_cover_all_types(monkeypatch, caplog):
    _no_key(monkeypatch)
    with caplog.at_level(logging.WARNING):
        out = gemini.extract_assumptions("anything")
    assert {a["check_type"] for a in out} == set(CHECK_TYPES)
    assert all(isinstance(a["params"], dict) and a["params"] for a in out)
    valid_days = next(a for a in out if a["check_type"] == "valid_days")
    assert valid_days["params"] == {
        "protocol_days": 7, "min_valid_days": 5, "day_cut_hour": 12,
        "max_offwrist_min": 240, "edge_offwrist_min": 60, "edge_window_min": 10,
        "malfunction_const_min": 60, "wake_count": 10, "quiet_epochs": 5,
        "min_sleep_h": 3,
    }
    assert any(r.levelno == logging.WARNING for r in caplog.records)


def test_fallback_explain_and_checkin_and_planned(monkeypatch):
    _no_key(monkeypatch)
    e = gemini.explain_event("Wear 10h", {"since": "09:00", "n": 3}, "t-test")
    assert "Wear 10h" in e and "t-test" in e and "09:00" in e and "*" not in e
    assert gemini.checkin_question("still_60s") != gemini.checkin_question("band_off")
    assert gemini.checkin_question("whatever")
    assert gemini.extract_planned_analysis("x") == ""


def test_extract_parses_and_validates(monkeypatch):
    payload = [
        {"text": "A", "source_quote": "q", "why": "w", "check_type": "wear_time", "params": {"min_hours": 10}},
        {"text": "B", "source_quote": None, "why": "w", "check_type": "nonsense", "params": "bad"},
        {"nope": 1},
        {"text": "C", "source_quote": "three valid days", "why": "w",
         "check_type": "valid_days", "params": {"min_valid_days": 3}},
    ]
    monkeypatch.setattr(gemini, "_generate", lambda *a, **k: "```json\n" + json.dumps(payload) + "\n```")
    out = gemini.extract_assumptions("p")
    assert [a["check_type"] for a in out] == ["wear_time", "manual", "valid_days"]
    assert out[0]["params"] == {"min_hours": 10}
    assert out[1]["params"] == {} and out[1]["source_quote"] is None
    assert out[2]["params"] == {"min_valid_days": 3}


@pytest.mark.parametrize("garbage", ["not json at all", "{}", "[]", "[1, 2]"])
def test_extract_garbage_falls_back(monkeypatch, garbage):
    monkeypatch.setattr(gemini, "_generate", lambda *a, **k: garbage)
    out = gemini.extract_assumptions("p")
    assert {a["check_type"] for a in out} == set(CHECK_TYPES)


def test_call_exception_falls_back(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("network")

    monkeypatch.setattr(gemini, "_generate", boom)
    assert gemini.extract_assumptions("p")
    assert gemini.explain_event("a", {}, "")
    assert gemini.checkin_question("band_off")
    assert gemini.extract_planned_analysis("p") == ""


def test_planned_analysis_parse(monkeypatch):
    monkeypatch.setattr(gemini, "_generate", lambda *a, **k: '{"planned_analysis": "An independent t-test."}')
    assert gemini.extract_planned_analysis("p") == "An independent t-test."


def test_explain_strips_markdown(monkeypatch):
    monkeypatch.setattr(gemini, "_generate", lambda *a, **k: "```\n**Band** broke. Fix it.\n```")
    assert gemini.explain_event("a", {}, "t") == "Band broke. Fix it."


def test_checkin_cached_per_trigger(monkeypatch):
    calls = []

    def fake(system, user, schema=None):
        calls.append(system)
        return "How alert are you, 1-5?"

    monkeypatch.setattr(gemini, "_generate", fake)
    assert gemini.checkin_question("still_60s") == "How alert are you, 1-5?"
    gemini.checkin_question("still_60s")
    assert len(calls) == 1
    gemini.checkin_question("band_off")
    assert len(calls) == 2


def test_pdf_to_text_junk():
    assert gemini.pdf_to_text(b"not a pdf") == ""
    assert gemini.pdf_to_text(b"") == ""


@pytest.mark.parametrize("temperature", [None, 0])
def test_generate_builds_config_without_network(monkeypatch, temperature):
    # Real config construction (schema accepted by SDK) with the client stubbed out.
    from google import genai

    seen = {}

    class FakeModels:
        def generate_content(self, model, contents, config):
            seen.update(model=model, config=config)

            class R:
                text = "[]"

            return R()

    class FakeClient:
        def __init__(self, api_key, http_options=None):
            self.models = FakeModels()

    monkeypatch.setattr(genai, "Client", FakeClient)
    assert gemini._generate("sys", "user", gemini._ASSUMPTION_SCHEMA, temperature=temperature) == "[]"
    assert seen["config"].response_mime_type == "application/json"
    assert seen["config"].system_instruction == "sys"
    assert seen["config"].temperature == temperature


def test_generate_fails_over_to_backup_model(monkeypatch):
    from google import genai

    tried = []

    class FakeModels:
        def generate_content(self, model, contents, config):
            tried.append(model)
            if model != gemini._BACKUP_MODEL:
                raise RuntimeError("503 UNAVAILABLE")

            class R:
                text = "ok"

            return R()

    class FakeClient:
        def __init__(self, api_key, http_options=None):
            self.models = FakeModels()

    monkeypatch.setattr(genai, "Client", FakeClient)
    assert gemini._generate("sys", "user") == "ok"
    assert tried == [gemini.settings.gemini_model, gemini._BACKUP_MODEL]


@pytest.mark.parametrize("second_fails", [False, True])
def test_explanation_retries_429_once(monkeypatch, second_fails):
    from google import genai
    from types import SimpleNamespace
    calls, sleeps = [], []
    class RateLimited(Exception):
        code = 429
    class FakeModels:
        def generate_content(self, **kwargs):
            calls.append(kwargs)
            if len(calls) == 1 or second_fails:
                raise RateLimited("quota")
            return SimpleNamespace(text="Recovered explanation.")
    monkeypatch.setattr(genai, "Client", lambda **kwargs: SimpleNamespace(models=FakeModels()))
    monkeypatch.setattr(gemini.time, "sleep", sleeps.append)
    text, source = gemini.explain_event_with_source("Wear daily", {}, "t-test")
    assert len(calls) == 2 and calls[0] == calls[1]
    assert sleeps == [20]
    assert source == ("fallback" if second_fails else "gemini")
    assert text


def test_extraction_429_does_not_sleep(monkeypatch):
    from google import genai
    from types import SimpleNamespace
    calls = []
    class FakeModels:
        def generate_content(self, **kwargs):
            calls.append(kwargs)
            raise RuntimeError("429 RESOURCE_EXHAUSTED")
    monkeypatch.setattr(genai, "Client", lambda **kwargs: SimpleNamespace(models=FakeModels()))
    monkeypatch.setattr(gemini.time, "sleep", lambda _: pytest.fail("extraction must not sleep"))
    assert gemini.extract_assumptions("protocol")
    assert len(calls) == len(set([gemini.settings.gemini_model, gemini._BACKUP_MODEL]))


def test_fallback_summary_and_generic_hide_raw_details(monkeypatch):
    _no_key(monkeypatch)
    detail = {"n_warning": 2, "n_evaluated": 8, "below": ["'P04'", '"P07"'], "min_valid_days": 5}
    groups = "Projected completers: Group A 3 of 4, Group B 3 of 4, against a minimum of 3 per group."
    first = "2 of 8 participants (P04, P07) are on pace to finish below 5 valid days."
    assert gemini.explain_event_with_source("Valid days", detail, "t-test", groups) == (first + " " + groups, "fallback")
    assert gemini.explain_event("Valid days", detail, "t-test") == first
    for raw in ({"label": "P01", "projected": 3, "secret": "RAW"}, {"off_since": "09:00", "state": "warning"}):
        text = gemini.explain_event("Wear daily", raw, "t-test")
        assert "t-test" in text and "alert notes" in text
        assert "RAW" not in text and "projected=" not in text and "state=" not in text
