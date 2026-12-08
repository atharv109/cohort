"""Compare real Gemini valid-day extraction against the Buxton thresholds.

Run from api/: python eval_extract.py. Returned assumptions are printed unchanged.
"""
import math
import logging
from pathlib import Path

import config
import gemini


PAPERS = [
    ("2015 Olson", "2015 Olson et al Sleep Health {24479}.methods.txt", 3),
    ("2019 Nahmod", "2019 Nahmod et al. Sleep {28121}.methods.txt", 5),
    ("2022 Nahmod", "2022 Nahmod et al J Urban Health {28935}.methods.txt", 5),
]


class FallbackDetector(logging.Handler):
    def __init__(self):
        super().__init__()
        self.used = False

    def emit(self, record):
        if record.getMessage().startswith("extract_assumptions falling back:"):
            self.used = True


def matches(value, expected):
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and abs(value - expected) <= 1)


def main():
    if not config.settings.gemini_api_key:
        print("GEMINI_API_KEY is missing; no model calls made. Configure it in the root .env.")
        return

    directory = Path(__file__).resolve().parent / "protocols" / "buxton"
    rows = []
    summaries = []
    for paper, filename, minimum in PAPERS:
        expected = {
            "max_offwrist_min": 240,
            "edge_offwrist_min": 60,
            "edge_window_min": 10,
            "min_valid_days": minimum,
            "malfunction_const_min": 60,
        }
        path = directory / filename
        if not path.is_file():
            print(f"{paper}: MISSING methods file {filename}")
            assumptions = []
        else:
            detector = FallbackDetector()
            gemini.log.addHandler(detector)
            try:
                extracted = gemini.extract_assumptions(path.read_text(encoding="utf-8"))
            finally:
                gemini.log.removeHandler(detector)
            assumptions = [a for a in extracted
                           if a["check_type"] == "valid_days"]
            if detector.used:
                print(f"{paper}: MODEL CALL FAILED; local fallback output (not scored): {assumptions!r}")
                assumptions = []
        print(f"\n{paper}: {len(assumptions)} valid_days assumptions" if assumptions
              else f"\n{paper}: MISSING valid_days assumption")
        for index, assumption in enumerate(assumptions, 1):
            print(f"  Assumption {index}: {assumption['text']}")
            print(f"  source_quote: {assumption['source_quote']!r}")
            print(f"  params: {assumption['params']!r}")

        correct, absent, wrong = [], [], []
        for param, target in expected.items():
            # Show every returned value if the model splits rules across assumptions.
            values = [a["params"][param] for a in assumptions if param in a["params"]]
            ok = bool(values) and all(matches(value, target) for value in values)
            returned = "ABSENT" if not values else ", ".join(repr(value) for value in values)
            rows.append((paper, param, str(target), returned, "ok" if ok else "MISS"))
            (correct if ok else wrong if values else absent).append(param)
        summary = (f"{paper}: correct [{', '.join(correct) or 'none'}]; "
                   f"absent [{', '.join(absent) or 'none'}]; wrong [{', '.join(wrong) or 'none'}]")
        print(summary)
        summaries.append(summary)

    print("\npaper       | param                 | expected | returned | match")
    for paper, param, target, returned, match in rows:
        print(f"{paper:11} | {param:21} | {target:8} | {returned:8} | {match}")
    print("Summary: " + " / ".join(summaries))


if __name__ == "__main__":
    main()
