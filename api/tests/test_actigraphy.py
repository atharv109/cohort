import json
from datetime import datetime, timedelta, timezone

from checks import actigraphy_day, cut_days, valid_days

START = datetime(2026, 10, 20, 12, tzinfo=timezone.utc)
NOW = START + timedelta(days=3)


def epoch(minutes, activity=20, on_wrist=True, day=0):
    return {"time": START + timedelta(days=day, minutes=minutes),
            "activity": activity, "on_wrist": on_wrist}


def day_epochs(day=0, off=()):
    # Sleep 22:00-06:00; varying waking counts avoid false malfunction.
    return [epoch(i / 2, 0 if 600 <= i / 2 < 1080 else 20 + i % 2,
                  not any(start <= i / 2 < end for start, end in off), day)
            for i in range(2880)]


def test_total_offwrist_boundary():
    for minutes, expected in ((239, "ok"), (240, "warning")):
        state, d = actigraphy_day(day_epochs(off=[(0, minutes)]), {}, NOW)
        assert state == expected
        assert d["valid"] == (minutes == 239)
        assert d["applicable"] is True and d["offwrist_min"] == minutes
        assert d["reasons"] == ([] if minutes == 239 else
                                ["total off-wrist time exceeds limit"])


def test_offwrist_onset_boundary():
    # Off-wrist covers the usual onset; the detected onset moves to re-wear.
    for minutes, expected in ((59, "ok"), (60, "warning")):
        state, d = actigraphy_day(day_epochs(off=[(590, 590 + minutes)]), {}, NOW)
        assert state == expected
        assert d["onset"] == epoch(590 + minutes)["time"].isoformat()
        assert d["reasons"] == ([] if minutes == 59 else
                                ["long off-wrist run near sleep onset or offset"])


def test_offwrist_after_offset_window():
    for delay, expected in ((11, "ok"), (9, "warning")):
        state, d = actigraphy_day(day_epochs(off=[(1080 + delay, 1140 + delay)]), {}, NOW)
        assert state == expected
        assert d["offset"] == epoch(1080)["time"].isoformat()
        assert d["reasons"] == ([] if delay == 11 else
                                ["long off-wrist run near sleep onset or offset"])


def test_malfunction_boundary_and_varying_counts():
    for count, expected in ((119, "ok"), (120, "warning")):
        state, d = actigraphy_day([epoch(i / 2, 15) for i in range(count)], {}, NOW)
        assert state == expected
        assert d["reasons"] == ([] if count == 119 else
                                ["constant nonzero activity while on-wrist"])
    assert actigraphy_day(day_epochs(), {}, NOW)[0] == "ok"


def test_malfunction_offwrist_and_missing_epochs_break_runs():
    epochs = [epoch(i / 2, 15) for i in range(120)]
    epochs[60]["on_wrist"] = False
    assert actigraphy_day(epochs, {}, NOW)[0] == "ok"
    epochs[60]["on_wrist"] = True
    del epochs[60]
    assert actigraphy_day(epochs, {}, NOW)[0] == "ok"


def test_off_all_night_no_sleep():
    state, d = actigraphy_day(day_epochs(off=[(600, 1080)]), {}, NOW)
    assert state == "warning" and d["valid"] is False
    assert d["onset"] is None and d["offset"] is None
    assert d["offwrist_min"] == 480
    assert d["reasons"] == ["total off-wrist time exceeds limit"]


def test_empty_day():
    state, d = actigraphy_day([], {}, NOW)
    assert state == "warning"
    assert d == {"applicable": True, "valid": False, "reasons": ["no data"],
                 "onset": None, "offset": None, "offwrist_min": 0, "note": "No data"}


def test_sleep_interval_and_json_detail():
    state, d = actigraphy_day(list(reversed(day_epochs())), {}, NOW)
    assert state == "ok"
    assert d["onset"] == epoch(600)["time"].isoformat()
    assert d["offset"] == epoch(1080)["time"].isoformat()
    json.dumps(d)


def test_sleep_merges_only_short_active_gaps():
    # Two 2-hour quiet stretches only qualify if the active gap is merged.
    for active_epochs, found in ((5, True), (6, False)):
        epochs = [epoch(600 + i / 2, 20 + i % 2 if 240 <= i < 240 + active_epochs else 0)
                  for i in range(480 + active_epochs)]
        _, d = actigraphy_day(epochs, {}, NOW)
        assert (d["onset"] is not None) == found
        if found:
            assert d["offset"] == epoch(600 + (480 + active_epochs) / 2)["time"].isoformat()


def test_offwrist_breaks_sleep_even_with_short_gap():
    epochs = [epoch(600 + i / 2, 0, i != 240) for i in range(481)]
    _, d = actigraphy_day(epochs, {}, NOW)
    assert d["onset"] is None and d["offset"] is None


def test_sleep_longest_night_interval_and_minimum():
    epochs = ([epoch(360 + i / 2, 0) for i in range(360)]
              + [epoch(660 + i / 2, 0) for i in range(480)])
    _, d = actigraphy_day(epochs, {}, NOW)
    assert d["onset"] == epoch(660)["time"].isoformat()
    assert d["offset"] == epoch(900)["time"].isoformat()
    for start, count, found in ((360, 360, True), (360, 359, False),
                                (0, 480, False), (1080, 360, False)):
        _, d = actigraphy_day([epoch(start + i / 2, 0) for i in range(count)], {}, NOW)
        assert (d["onset"] is not None) == found


def test_day_cut_boundary_and_override():
    epochs = [epoch(1440), epoch(0), epoch(-0.5)]
    assert cut_days(epochs, {}) == {
        "2026-10-19": [epoch(-0.5)], "2026-10-20": [epoch(0)],
        "2026-10-21": [epoch(1440)],
    }
    assert cut_days([epoch(-60), epoch(-60.5)], {"day_cut_hour": 11}) == {
        "2026-10-19": [epoch(-60.5)], "2026-10-20": [epoch(-60)],
    }


def test_projection_all_valid():
    epochs = [e for day in range(3) for e in day_epochs(day)]
    state, d = valid_days(epochs, {}, NOW)
    assert state == "ok" and d["applicable"] is True
    assert d["valid_so_far"] == 3 and d["days_completed"] == 3
    assert d["remaining"] == 4 and d["projected"] == 7
    assert d["max_possible"] == 7 and d["min_valid_days"] == 5
    assert d["cannot_reach"] is False
    assert [day["date"] for day in d["days"]] == ["2026-10-20", "2026-10-21", "2026-10-22"]
    assert all(day["valid"] and not day["reasons"] for day in d["days"])
    assert set(d["days"][0]) == {"date", "valid", "reasons", "onset", "offset", "offwrist_min", "note"}
    assert d["alert"] is None and d["days"][0]["note"] == ""
    json.dumps(d)


def test_projection_one_valid():
    epochs = day_epochs() + day_epochs(1, [(0, 240)]) + day_epochs(2, [(0, 240)])
    state, d = valid_days(epochs, {}, NOW)
    assert state == "warning"
    assert d["valid_so_far"] == 1 and d["days_completed"] == 3
    assert d["remaining"] == 4 and d["projected"] == 1 + 1 / 3 * 4
    assert d["max_possible"] == 5 and d["cannot_reach"] is False
    assert d["days"][1]["note"] == "Watch off 4 h"
    assert d["alert"] == ("Watch off 4 h on days 2 and 3. 1 of 3 days valid so far, needs 5. "
                          "On pace for 2.3. Contact today.")


def test_projection_cannot_reach_and_remaining_clamped():
    for protocol_days in (2, 3):
        state, d = valid_days(day_epochs(), {"protocol_days": protocol_days}, NOW)
        assert state == "warning"
        assert d["valid_so_far"] == 1 and d["days_completed"] == 3
        assert d["remaining"] == 0 and d["projected"] == 1
        assert d["max_possible"] == 1 and d["cannot_reach"] is True
        assert d["alert"].endswith("Cannot reach 5 valid days even if every remaining day is worn.")


def test_missing_days_and_incomplete_day():
    state, d = valid_days(day_epochs() + day_epochs(3), {}, NOW + timedelta(hours=1))
    assert state == "warning" and d["days_completed"] == 3
    assert d["valid_so_far"] == 1
    assert d["days"][1]["reasons"] == d["days"][2]["reasons"] == ["no data"]
    assert d["days"][1]["note"] == "No data"


def test_plain_code_duration_notes():
    assert actigraphy_day(day_epochs(off=[(0, 310)]), {}, NOW)[1]["note"] == "Watch off 5 h 10 min"
    assert actigraphy_day(day_epochs(off=[(590, 665)]), {}, NOW)[1]["note"] == "75 min off-wrist at sleep onset"
    assert actigraphy_day(day_epochs(off=[(1089, 1164)]), {}, NOW)[1]["note"] == "75 min off-wrist at sleep offset"
    assert actigraphy_day([epoch(i / 2, 37) for i in range(360)], {}, NOW)[1]["note"] == "Same reading repeated 3 h"


def test_zero_completed_days_and_empty_stream():
    assert valid_days([], {}, NOW) == ("ok", {"applicable": False})
    state, d = valid_days([epoch(0)], {}, START + timedelta(hours=1))
    assert state == "warning" and d["days"] == []
    assert d["valid_so_far"] == d["days_completed"] == d["projected"] == 0
    assert d["remaining"] == d["max_possible"] == 7
    assert d["cannot_reach"] is False


def test_parameter_overrides():
    assert actigraphy_day(day_epochs(off=[(0, 239)]), {"max_offwrist_min": 239}, NOW)[0] == "warning"
    assert actigraphy_day(day_epochs(off=[(1089, 1149)]), {"edge_window_min": 8}, NOW)[0] == "ok"
    assert actigraphy_day(day_epochs(off=[(1089, 1149)]), {"edge_offwrist_min": 61}, NOW)[0] == "ok"
    assert actigraphy_day([epoch(i / 2, 15) for i in range(120)],
                          {"malfunction_const_min": 61}, NOW)[0] == "ok"
    _, d = actigraphy_day([epoch(600 + i / 2, i % 2 + 1) for i in range(360)],
                          {"wake_count": 2, "min_sleep_h": 3}, NOW)
    assert d["onset"] == epoch(600)["time"].isoformat()
    assert valid_days(day_epochs(), {"protocol_days": 1, "min_valid_days": 1},
                      START + timedelta(days=1))[0] == "ok"
