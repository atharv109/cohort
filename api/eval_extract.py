"""Compare real Gemini valid-day extraction against the Buxton thresholds.

Run from api/: python eval_extract.py. Returned assumptions are printed unchanged.
"""
import math
import logging
import re
from pathlib import Path

import config
import gemini


PAPERS = [
    ("2015 Olson", "2015 Olson et al Sleep Health {24479}.methods.txt", 3),
    ("2019 Nahmod", "2019 Nahmod et al. Sleep {28121}.methods.txt", None),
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


def clean_olson_glyphs(text):
    # 2015 pypdf glyphs before numbers: standalone N -> >=; b (including joined ofb10) -> <.
    text = re.sub(r'\bN(?=\s*\d)', '>=', text)
    return re.sub(r'(?:\bb|(?<=of)b)(?=\s*\d)', '<', text)


def main():
    if not config.settings.gemini_api_key:
        print("GEMINI_API_KEY is missing; no model calls made. Configure it in the root .env.")
        return

    directory = Path(__file__).resolve().parent / "protocols" / "buxton"
    rows = []
    summaries = []
    print("Final extraction prompt (temperature=0):")
    print(gemini.EXTRACT_SYSTEM)
    for paper, filename, minimum in PAPERS:
        expected = {
            "max_offwrist_min": 240,
            "edge_offwrist_min": 60,
            "edge_window_min": 10,
            "min_valid_days": minimum,
            "malfunction_const_min": None,
        }
        path = directory / filename
        counts = dict.fromkeys(expected, 0)
        returned_runs = {param: [] for param in expected}
        for run in range(1, 4):
            assumptions = []
            if not path.is_file():
                print(f"{paper}: MISSING methods file {filename}")
            else:
                detector = FallbackDetector()
                gemini.log.addHandler(detector)
                try:
                    extracted = gemini.extract_assumptions(path.read_text(encoding="utf-8"))
                finally:
                    gemini.log.removeHandler(detector)
                assumptions = [a for a in extracted if a["check_type"] == "valid_days"]
                if detector.used:
                    print(f"{paper} run {run}: MODEL CALL FAILED; local fallback output (not scored): {assumptions!r}")
                    assumptions = []
            print(f"\n{paper} run {run}: {len(assumptions)} valid_days assumptions" if assumptions
                  else f"\n{paper} run {run}: MISSING valid_days assumption")
            for index, assumption in enumerate(assumptions, 1):
                print(f"  Assumption {index}: {assumption['text']}")
                print(f"  source_quote: {assumption['source_quote']!r}")
                print(f"  params: {assumption['params']!r}")

            correct, absent, wrong = [], [], []
            for param, target in expected.items():
                values = [a["params"][param] for a in assumptions if param in a["params"]]
                if target is None:
                    # No inclusion minimum is stated in 2019, so a numeric value is acceptable.
                    ok = not values or (paper == "2019 Nahmod" and param == "min_valid_days"
                                        and all(matches(v, v) for v in values))
                else:
                    ok = bool(values) and all(matches(value, target) for value in values)
                ok = bool(assumptions) and ok
                counts[param] += int(ok)
                returned = "ABSENT" if not values else ", ".join(repr(value) for value in values)
                returned_runs[param].append(returned if assumptions else "MISSING")
                (correct if ok else wrong if values else absent).append(param)
            print(f"{paper} run {run}: correct [{', '.join(correct) or 'none'}]; "
                  f"absent misses [{', '.join(absent) or 'none'}]; wrong [{', '.join(wrong) or 'none'}]")
        for param, target in expected.items():
            rows.append((paper, param, "not stated" if target is None else str(target),
                         " / ".join(returned_runs[param]), counts[param]))
        summaries.append(f"{paper}: " + ", ".join(f"{p} {n}/3" for p, n in counts.items()))

    print("\npaper       | param                 | expected   | returned (runs 1 / 2 / 3) | x/3")
    for paper, param, target, returned, count in rows:
        print(f"{paper:11} | {param:21} | {target:10} | {returned} | {count}/3")
    print("Summary: " + " / ".join(summaries))


if __name__ == "__main__":
    main()
