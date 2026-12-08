"""Gemini wrapper: assumption extraction, explanations, check-in questions, PDF text.

Public functions never raise. With no GEMINI_API_KEY or on any call/parse error they
return deterministic fallbacks and log a warning. All model calls go through `_generate`.
"""
import io
import json
import logging
import re
import time

from config import settings

log = logging.getLogger(__name__)

_TIMEOUT_MS = 20_000
_BACKUP_MODEL = "gemini-3.1-flash-lite"  # used when settings.gemini_model is busy or down

# Mirrors checks.CHECK_TYPES / checks.DEFAULT_PARAMS (kept local: checks.py is not imported here).
CHECK_TYPES = [
    "band_contact", "non_wear_motion", "data_gap", "sampling_rate",
    "wear_time", "group_balance", "dropout_projection", "test_validity", "valid_days",
]
DEFAULT_PARAMS: dict[str, dict] = {
    "band_contact": {"min_seconds": 5},
    "non_wear_motion": {"threshold": 0.006, "window_s": 60, "min_coverage": 0.8},
    "data_gap": {"max_gap_s": 30},
    "sampling_rate": {"expected_hz": 50, "tolerance": 0.25},
    "wear_time": {"min_hours": 10},
    "group_balance": {"max_gap_points": 20, "ratio_min": 0.67, "ratio_max": 1.5},
    "dropout_projection": {"target_n": 26},
    "test_validity": {"min_n_per_group": 12},
    "valid_days": {
        "protocol_days": 7, "min_valid_days": 5, "day_cut_hour": 12,
        "max_offwrist_min": 240, "edge_offwrist_min": 60, "edge_window_min": 10,
        "malfunction_const_min": 60, "wake_count": 10, "quiet_epochs": 5,
        "min_sleep_h": 3,
    },
}

EXTRACT_SYSTEM = (
    "You extract the assumptions a research study depends on. Return JSON only, matching the schema. "
    "Include stated assumptions (quote the sentence) and implied ones (source_quote = null, explain in 'why'). "
    "Map each to one check_type from this list, or 'manual' if none fits: "
    + ", ".join(CHECK_TYPES)
    + ". Fill params with numbers from the protocol when present (min_hours, min_n_per_group, expected_hz, target_n). "
    "Map actigraphy valid-day rules to one consolidated valid_days assumption: protocol_days = recording length in days; min_valid_days = participant inclusion minimum of valid recording days (not a separate variability statistic minimum); day_cut_hour = day boundary hour; max_offwrist_min = total daily off-wrist limit; edge_offwrist_min = off-wrist duration invalidating a sleep boundary; edge_window_min = proximity window around sleep onset/offset; malfunction_const_min = explicitly stated duration of constant-count device malfunction; wake_count = activity count threshold for sleep onset/offset; quiet_epochs = consecutive quiet epochs; min_sleep_h = minimum sleep interval duration in hours, never an edge window; convert hours to minutes for *_min, include every stated threshold, and omit unstated values rather than inventing them. "
    "Return roughly 10 assumptions."
)
EXPLAIN_SYSTEM = (
    "Explain this broken study assumption to a researcher in 3 short sentences: "
    "1) what broke and since when, 2) which planned analysis it threatens, 3) the usual fix. "
    "No hedging, no markdown."
)
CHECKIN_SYSTEM = (
    "Write one friendly question (max 15 words) for a study participant whose device just detected: {trigger}. "
    "Offer a 1-5 scale or yes/no. No medical advice."
)
PLANNED_SYSTEM = (
    "From this study protocol, state the primary planned analysis in one sentence. "
    'Return JSON only: {"planned_analysis": string}. Use an empty string if none.'
)

_ASSUMPTION_SCHEMA = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "text": {"type": "string"},
            "source_quote": {"type": "string", "nullable": True},
            "why": {"type": "string"},
            "check_type": {"type": "string", "enum": CHECK_TYPES + ["manual"]},
            "params": {
                "type": "object",
                "properties": {
                    "min_hours": {"type": "number"},
                    "min_n_per_group": {"type": "number"},
                    "expected_hz": {"type": "number"},
                    "target_n": {"type": "number"},
                    "protocol_days": {"type": "number"},
                    "min_valid_days": {"type": "number"},
                    "day_cut_hour": {"type": "number"},
                    "max_offwrist_min": {"type": "number"},
                    "edge_offwrist_min": {"type": "number"},
                    "edge_window_min": {"type": "number"},
                    "malfunction_const_min": {"type": "number"},
                    "wake_count": {"type": "number"},
                    "quiet_epochs": {"type": "number"},
                    "min_sleep_h": {"type": "number"},
                },
            },
        },
        "required": ["text", "why", "check_type", "params"],
    },
}
_PLANNED_SCHEMA = {
    "type": "object",
    "properties": {"planned_analysis": {"type": "string"}},
    "required": ["planned_analysis"],
}

_checkin_cache: dict[str, str] = {}

_CHECKIN_FALLBACK = {
    "still_60s": "You've been still for a minute. How alert do you feel, 1 (drowsy) to 5 (sharp)?",
    "band_off": "Did your band come off just now? Please answer yes or no.",
}
_CHECKIN_DEFAULT = "How are you feeling right now, from 1 (poor) to 5 (great)?"


# ---------------------------------------------------------------- helpers

def _generate(system: str, user: str, schema: dict | None = None, *, temperature: float | None = None, retry_429: bool = False) -> str:
    """Return raw text; explanation callers alone opt into one delayed 429 retry."""
    from google import genai
    from google.genai import types

    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY not set")
    # Short timeout: a busy model (503 / hang) should fail over fast, not stall a live demo.
    client = genai.Client(api_key=settings.gemini_api_key, http_options=types.HttpOptions(timeout=_TIMEOUT_MS))
    cfg = {"system_instruction": system}
    if temperature is not None:
        cfg["temperature"] = temperature
    if schema is not None:
        cfg["response_mime_type"] = "application/json"
        cfg["response_schema"] = schema
    last: Exception | None = None
    retried = False
    for model in dict.fromkeys([settings.gemini_model, _BACKUP_MODEL]):  # primary, then backup
        try:
            resp = client.models.generate_content(
                model=model, contents=user, config=types.GenerateContentConfig(**cfg))
            return resp.text or ""
        except Exception as e:  # 503 high demand, 429, timeout: try the next model
            if retry_429 and _is_429(e) and not retried:
                retried = True
                time.sleep(20)
                # Retry this request once; any second failure goes straight to fallback.
                resp = client.models.generate_content(
                    model=model, contents=user, config=types.GenerateContentConfig(**cfg))
                return resp.text or ""
            log.warning("gemini model %s failed: %s", model, str(e)[:120])
            last = e
    raise last


def _strip_fences(text: str) -> str:
    t = (text or "").strip()
    m = re.match(r"^```[a-zA-Z0-9_-]*\s*\n?(.*?)\n?```\s*$", t, re.DOTALL)
    return (m.group(1) if m else t).strip()


def _strip_markdown(text: str) -> str:
    t = _strip_fences(text)
    t = re.sub(r"[*_`#>]+", "", t)
    return re.sub(r"\s+", " ", t).strip()


def _has_key() -> bool:
    return bool(settings.gemini_api_key)


# ---------------------------------------------------------------- fallbacks

def _fallback_assumptions() -> list[dict]:
    canned = [
        ("band_contact", "The wrist band stays in contact with the skin while worn.",
         "Implied: signal quality depends on skin contact."),
        ("non_wear_motion", "Participants wear the phone and it moves with them.",
         "Implied: a perfectly still phone suggests it was put down."),
        ("data_gap", "Devices stream data continuously without long gaps.",
         "Implied: gaps make the recording incomplete."),
        ("sampling_rate", "Sensors sample at the planned rate.",
         "Implied: analysis assumes a consistent sampling frequency."),
        ("wear_time", "Participants wear the device at least the required hours per day.",
         "Daily wear-time criterion for valid days."),
        ("group_balance", "The two groups stay balanced in size and compliance.",
         "Implied: unbalanced groups bias the comparison."),
        ("dropout_projection", "Enough participants remain to the end of the study.",
         "Implied: attrition must stay within the power analysis margin."),
        ("test_validity", "Each group keeps enough participants for the planned test.",
         "The planned t-test needs a minimum n per group."),
        ("valid_days", "Participants provide enough valid actigraphy days for analysis.",
         "Implied: participant-level analysis requires sufficient valid recording days."),
    ]
    return [
        {"text": t, "source_quote": None, "why": why, "check_type": ct, "params": dict(DEFAULT_PARAMS[ct])}
        for ct, t, why in canned
    ]


def _is_429(error: Exception) -> bool:
    return (str(getattr(error, "code", "")) == "429"
            or str(getattr(error, "status_code", "")) == "429"
            or re.search(r"\b429\b", str(error)) is not None)


def _fallback_explanation(assumption_text: str, detail: dict, planned_analysis: str,
                          groups_line: str = "") -> str:
    detail = detail if isinstance(detail, dict) else {}
    if all(key in detail for key in ("n_warning", "n_evaluated", "below", "min_valid_days")):
        names = ", ".join(str(name).replace("'", "").replace('"', "") for name in detail["below"])
        sentence = (f"{detail['n_warning']} of {detail['n_evaluated']} participants ({names}) "
                    f"are on pace to finish below {detail['min_valid_days']} valid days.")
        return f"{sentence} {groups_line}".strip()
    affected = " for the affected participant" if detail.get("label") else ""
    since = detail.get("since") or detail.get("off_since") or detail.get("still_since") or detail.get("last_seen")
    when = f" since {since}" if since else ""
    return (f'The assumption "{assumption_text}" no longer holds{affected}{when}. '
            f"This may affect {planned_analysis or 'the planned analysis'}. "
            "The dashboard shows which participants are affected and their alert notes.")


# ---------------------------------------------------------------- public API

def _validate_assumptions(raw) -> list[dict]:
    if not isinstance(raw, list):
        raise ValueError("expected a JSON array")
    out = []
    for item in raw:
        if not isinstance(item, dict) or not str(item.get("text") or "").strip():
            continue
        ct = item.get("check_type")
        params = item.get("params")
        sq = item.get("source_quote")
        out.append({
            "text": str(item["text"]).strip(),
            "source_quote": str(sq) if sq else None,
            "why": str(item.get("why") or ""),
            "check_type": ct if ct in CHECK_TYPES else "manual",
            "params": params if isinstance(params, dict) else {},
        })
    if not out:
        raise ValueError("no valid assumptions")
    return out


def extract_assumptions(protocol_text: str) -> list[dict]:
    try:
        if not _has_key():
            raise RuntimeError("GEMINI_API_KEY not set")
        raw = _generate(EXTRACT_SYSTEM, protocol_text, _ASSUMPTION_SCHEMA, temperature=0)
        return _validate_assumptions(json.loads(_strip_fences(raw)))
    except Exception as e:
        log.warning("extract_assumptions falling back: %s", e)
        return _fallback_assumptions()


def extract_planned_analysis(protocol_text: str) -> str:
    try:
        if not _has_key():
            raise RuntimeError("GEMINI_API_KEY not set")
        raw = _generate(PLANNED_SYSTEM, protocol_text, _PLANNED_SCHEMA)
        data = json.loads(_strip_fences(raw))
        val = data.get("planned_analysis") if isinstance(data, dict) else data
        return val.strip() if isinstance(val, str) else ""
    except Exception as e:
        log.warning("extract_planned_analysis failed: %s", e)
        return ""


def explain_event(assumption_text: str, detail: dict, planned_analysis: str,
                  groups_line: str = "") -> str:
    return explain_event_with_source(assumption_text, detail, planned_analysis, groups_line)[0]


def explain_event_with_source(assumption_text: str, detail: dict, planned_analysis: str,
                              groups_line: str = "") -> tuple[str, str]:
    try:
        if not _has_key():
            raise RuntimeError("GEMINI_API_KEY not set")
        user = (
            f"Assumption: {assumption_text}\n"
            f"Detail: {json.dumps(detail, default=str)}\n"
            f"Planned analysis: {planned_analysis}\n{groups_line}"
        )
        text = _strip_markdown(_generate(EXPLAIN_SYSTEM, user, retry_429=True))
        if not text:
            raise ValueError("empty explanation")
        return text, "gemini"
    except Exception as e:
        log.warning("explain_event falling back: %s", e)
        return _fallback_explanation(assumption_text, detail, planned_analysis, groups_line), "fallback"


def checkin_question(trigger: str) -> str:
    if trigger in _checkin_cache:
        return _checkin_cache[trigger]
    try:
        if not _has_key():
            raise RuntimeError("GEMINI_API_KEY not set")
        q = _strip_markdown(_generate(CHECKIN_SYSTEM.format(trigger=trigger), f"Trigger: {trigger}"))
        if not q:
            raise ValueError("empty question")
        _checkin_cache[trigger] = q
        return q
    except Exception as e:
        log.warning("checkin_question falling back: %s", e)
        return _CHECKIN_FALLBACK.get(trigger, _CHECKIN_DEFAULT)


def pdf_to_text(data: bytes) -> str:
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        return "\n".join((p.extract_text() or "") for p in reader.pages).strip()
    except Exception as e:
        log.warning("pdf_to_text failed: %s", e)
        return ""
