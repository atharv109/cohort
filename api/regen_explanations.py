"""Retry only fallback explanations; legacy events with NULL explained_by are untouched.

New events snapshot assumption_text, planned_analysis and groups_line under
detail.explanation_inputs. Regeneration reuses that snapshot, even after edits or
replay. Older fallback rows without a snapshot use the current assumption/study.
No events are deleted and no seed data is modified.
"""
import argparse

import db
import gemini


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--join-code", required=True)
    args = parser.parse_args(argv)
    study = db.fetch_one("SELECT id, planned_analysis FROM studies WHERE join_code = %s",
                         (args.join_code.upper(),))
    if study is None:
        parser.error("Study not found")
    events = db.fetch_all(
        "SELECT e.id, e.detail, a.text FROM events e "
        "LEFT JOIN assumptions a ON a.id = e.assumption_id "
        "WHERE e.study_id = %s AND e.explained_by = 'fallback' ORDER BY e.id", (study["id"],))
    succeeded = 0
    for event in events:
        detail = event["detail"]
        inputs = detail.get("explanation_inputs", {})
        explanation, source = gemini.explain_event_with_source(
            inputs.get("assumption_text", event["text"] or "The study assumption"), detail,
            inputs.get("planned_analysis", study["planned_analysis"] or ""), inputs.get("groups_line", ""))
        db.execute("UPDATE events SET explanation = %s, explained_by = %s WHERE id = %s",
                   (explanation, source, event["id"]))
        succeeded += source == "gemini"
        print(f"Event {event['id']}: {source}")
    print(f"Retried {len(events)}; gemini {succeeded}; still fallback {len(events) - succeeded}")


if __name__ == "__main__":
    try:
        main()
    finally:
        db.close_pool()
