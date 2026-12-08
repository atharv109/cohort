"""Verify extracted quotes after parsing, before storing assumptions."""
import re


def _whitespace(text: str) -> str:
    return " ".join(text.split())


def normalize_source_quotes(assumptions: list[dict], protocol_text: str) -> list[dict]:
    """Score sentences by distinct numeric param values; ties keep the earliest.

    Numeric boundaries also match document forms such as 60 min, 4-hour and 30-s,
    without treating 4 as a match inside 4846 or 9.4. No unit conversions are inferred.
    """
    protocol = _whitespace(protocol_text)
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-Z])", protocol)
    out = []
    for assumption in assumptions:
        item = dict(assumption)
        quote = item.get("source_quote")
        if quote and _whitespace(quote) and _whitespace(quote) in protocol:
            item["source_quote_origin"] = "gemini"
        else:
            params = item.get("params") or {}
            values = {f"{value:g}" for value in params.values()
                      if isinstance(value, (int, float)) and not isinstance(value, bool)}
            # A unit-attached number ("60 min", "4 h") is a real threshold; a bare
            # number is noise ("1, 3, 5, 9 years old"), so it only breaks ties.
            unit = [re.compile(r"(?<![\w.])" + re.escape(value)
                               + r"\s*[-\s]?\s*(?:min(?:ute)?s?|hours?|h)\b") for value in values]
            bare = [re.compile(r"(?<![\w.])" + re.escape(value) + r"(?!\w|\.\d)") for value in values]
            best, score = None, 99
            for sentence in sentences:
                matched = 100 * sum(bool(p.search(sentence)) for p in unit) \
                    + sum(bool(p.search(sentence)) for p in bare)
                if matched > score:
                    best, score = sentence, matched
            item["source_quote"] = best
            item["source_quote_origin"] = "cohort" if best else None
        out.append(item)
    return out
