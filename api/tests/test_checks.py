import json
from datetime import datetime, timedelta, timezone

import checks
from checks import (
    band_contact, non_wear_motion, data_gap, sampling_rate, wear_time,
    group_balance, dropout_projection, test_validity as validity,
)

NOW = datetime(2026, 10, 24, 12, 0, 0, tzinfo=timezone.utc)


def ago(s):
    return NOW - timedelta(seconds=s)


def test_exports():
    assert checks.CHECK_TYPES == [
        "band_contact", "non_wear_motion", "data_gap", "sampling_rate", "wear_time",
        "group_balance", "dropout_projection", "test_validity", "valid_days",
    ]
    assert checks.PARTICIPANT_LEVEL == set(checks.CHECK_TYPES[:5]) | {"valid_days"}
    assert checks.STUDY_LEVEL == set(checks.CHECK_TYPES[5:-1])
    assert set(checks.DEFAULT_PARAMS) == set(checks.CHECK_TYPES) | {"actigraphy_day"}
    assert checks.DEFAULT_PARAMS["band_contact"] == {"min_seconds": 5}
    assert checks.DEFAULT_PARAMS["non_wear_motion"] == {"threshold": 0.006, "window_s": 60, "min_coverage": 0.8}
    assert checks.DEFAULT_PARAMS["data_gap"] == {"max_gap_s": 30}
    assert checks.DEFAULT_PARAMS["sampling_rate"] == {"expected_hz": 50, "tolerance": 0.25}
    assert checks.DEFAULT_PARAMS["wear_time"] == {"min_hours": 10}
    assert checks.DEFAULT_PARAMS["group_balance"] == {"max_gap_points": 20, "ratio_min": 0.67, "ratio_max": 1.5}
    assert checks.DEFAULT_PARAMS["test_validity"] == {"min_n_per_group": 12}


# ---- band_contact
def _band(*pairs):  # (seconds_ago, on_skin)
    return [{"time": ago(s), "on_skin": on} for s, on in pairs]


def test_band_contact_empty():
    state, d = band_contact([], {}, NOW)
    assert state == "ok" and d["applicable"] is False


def test_band_contact_on_skin_ok():
    state, d = band_contact(_band((2, True), (1, True)), {}, NOW)
    assert state == "ok" and d["applicable"] is True


def test_band_contact_off_boundary():
    # unsorted input; off run starts 5 s ago -> exactly min_seconds -> warning
    state, d = band_contact(_band((1, False), (10, True), (5, False)), {}, NOW)
    assert state == "warning"
    assert d["seconds_off"] == 5
    assert d["off_since"] == ago(5).isoformat()


def test_band_contact_off_just_under():
    state, _ = band_contact(_band((10, True), (4, False)), {}, NOW)
    assert state == "ok"


def test_band_contact_recovered_run_ignored():
    # old long off run, but latest reading is on
    state, _ = band_contact(_band((50, False), (40, False), (1, True)), {}, NOW)
    assert state == "ok"


def test_band_contact_newest_run_only():
    # older off run, then on, then a short off run
    state, d = band_contact(_band((50, False), (30, True), (3, False)), {}, NOW)
    assert state == "ok"


def test_band_contact_override():
    state, _ = band_contact(_band((4, False)), {"min_seconds": 3}, NOW)
    assert state == "warning"


# ---- non_wear_motion
def _still(n=60, std=0.001, earliest=60):
    return [{"time": ago(earliest - i), "mag_std": std} for i in range(n)]


def test_non_wear_empty():
    state, d = non_wear_motion([], {}, NOW)
    assert state == "ok" and d["applicable"] is False


def test_non_wear_still_warns():
    state, d = non_wear_motion(_still(), {}, NOW)
    assert state == "warning"
    assert d["n_readings"] == 60 and d["max_std"] == 0.001
    assert d["still_since"] == ago(60).isoformat()


def test_non_wear_coverage_boundary():
    assert non_wear_motion(_still(n=48), {}, NOW)[0] == "warning"  # 0.8 exactly
    assert non_wear_motion(_still(n=47), {}, NOW)[0] == "ok"


def test_non_wear_earliest_boundary():
    assert non_wear_motion(_still(earliest=55), {}, NOW)[0] == "warning"  # now - 60 + 5
    assert non_wear_motion(_still(earliest=54), {}, NOW)[0] == "ok"


def test_non_wear_threshold_strict():
    r = _still()
    r[10]["mag_std"] = 0.006  # equal to threshold -> not < threshold
    state, d = non_wear_motion(r, {}, NOW)
    assert state == "ok" and d["applicable"] is True


def test_non_wear_override():
    state, _ = non_wear_motion(_still(std=0.01), {"threshold": 0.02}, NOW)
    assert state == "warning"
    r = _still(n=30, earliest=30)
    assert non_wear_motion(r, {"window_s": 30}, NOW)[0] == "warning"
    assert non_wear_motion(_still(n=40), {"min_coverage": 0.9}, NOW)[0] == "ok"


# ---- data_gap
def test_data_gap_not_active():
    state, d = data_gap(ago(100), "withdrawn", {}, NOW)
    assert state == "ok" and d["applicable"] is False


def test_data_gap_none():
    state, d = data_gap(None, "active", {}, NOW)
    assert state == "ok" and d["applicable"] is False


def test_data_gap_boundary():
    assert data_gap(ago(29), "active", {}, NOW)[0] == "ok"
    state, d = data_gap(ago(30), "active", {}, NOW)
    assert state == "warning" and d["gap_s"] == 30 and d["last_seen"] == ago(30).isoformat()
    assert d["applicable"] is True


def test_data_gap_override():
    assert data_gap(ago(10), "active", {"max_gap_s": 10}, NOW)[0] == "warning"


# ---- sampling_rate
def test_sampling_empty():
    state, d = sampling_rate([], {}, NOW)
    assert state == "ok" and d["applicable"] is False


def test_sampling_boundaries():
    assert sampling_rate([50, 50], {}, NOW)[0] == "ok"
    assert sampling_rate([37.5], {}, NOW)[0] == "ok"   # exactly -25%
    assert sampling_rate([62.5], {}, NOW)[0] == "ok"   # exactly +25%
    state, d = sampling_rate([37, 37], {}, NOW)
    assert state == "warning" and d["mean_n"] == 37 and d["expected"] == 50
    assert sampling_rate([63], {}, NOW)[0] == "warning"


def test_sampling_override():
    assert sampling_rate([25], {"expected_hz": 25}, NOW)[0] == "ok"
    assert sampling_rate([40], {"tolerance": 0.1}, NOW)[0] == "warning"


# ---- wear_time
def test_wear_time_boundary():
    # noon: required = 600 * 0.5 = 300
    assert wear_time(300, 720, {}, NOW)[0] == "ok"
    state, d = wear_time(299, 720, {}, NOW)
    assert state == "warning" and d["required_minutes"] == 300 and d["valid_minutes"] == 299
    assert d["applicable"] is True


def test_wear_time_start_of_day():
    # required < 1 -> ok even with zero valid minutes
    assert wear_time(0, 2, {}, NOW)[0] == "ok"


def test_wear_time_override():
    assert wear_time(100, 720, {"min_hours": 2}, NOW)[0] == "ok"  # required 60
    # required = 240*0.5 = 120 > 100 -> warning
    assert wear_time(100, 720, {"min_hours": 4}, NOW)[0] == "warning"


# ---- group_balance
def _g(ea, aa, ca, eb, ab, cb):
    return {"A": {"enrolled": ea, "active": aa, "compliant": ca},
            "B": {"enrolled": eb, "active": ab, "compliant": cb}}


def test_group_balance_ok():
    state, d = group_balance(_g(15, 15, 15, 15, 15, 15), {}, NOW)
    assert state == "ok" and d["applicable"] is True


def test_group_balance_gap_boundary():
    # shares 1.0 vs 0.8 -> gap 20 points exactly -> ok (strict >)
    assert group_balance(_g(10, 10, 10, 10, 10, 8), {}, NOW)[0] == "ok"
    state, d = group_balance(_g(100, 100, 100, 100, 100, 79), {}, NOW)
    assert state == "broken" and "share" in d["reason"]
    assert d["shares"] == {"A": 1.0, "B": 0.79}
    assert d["active"] == {"A": 100, "B": 100}


def test_group_balance_ratio():
    # equal shares, active ratio 2.0 > 1.5
    state, d = group_balance(_g(10, 10, 10, 5, 5, 5), {}, NOW)
    assert state == "broken" and "ratio" in d["reason"]
    # ratio exactly 1.5 ok
    assert group_balance(_g(9, 9, 9, 6, 6, 6), {}, NOW)[0] == "ok"


def test_group_balance_one_group_empty():
    state, _ = group_balance(_g(10, 10, 10, 0, 0, 0), {}, NOW)
    assert state == "broken"
    assert group_balance(_g(10, 0, 0, 10, 0, 0), {}, NOW)[0] == "ok"  # both 0 active, equal shares


def test_group_balance_zero_enrolled():
    state, d = group_balance(_g(0, 0, 0, 0, 0, 0), {}, NOW)
    assert state == "ok" and d["shares"] == {"A": 0, "B": 0}


def test_group_balance_override():
    assert group_balance(_g(10, 10, 10, 10, 10, 5), {"max_gap_points": 60}, NOW)[0] == "ok"
    assert group_balance(_g(10, 10, 10, 6, 6, 6), {"ratio_max": 2.0}, NOW)[0] == "ok"


# ---- dropout_projection
def test_dropout_boundaries():
    p = {"target_n": 10}
    # no loss: projected = active
    state, d = dropout_projection(10, 10, 5, 10, p, NOW)
    assert state == "warning" and d["projected_completers"] == 10  # < 11
    assert dropout_projection(12, 12, 5, 10, p, NOW)[0] == "ok"
    assert dropout_projection(9, 9, 5, 10, p, NOW)[0] == "broken"


def test_dropout_clamped_and_day_zero():
    state, d = dropout_projection(10, 2, 0, 10, {"target_n": 5}, NOW)
    # loss_rate 8/max(0,1)=8; projected = 2 - 8*10 -> clamp 0
    assert state == "broken" and d["projected_completers"] == 0 and d["loss_per_day"] == 8
    assert d["target_n"] == 5 and d["applicable"] is True


def test_dropout_override_target():
    assert dropout_projection(30, 30, 7, 14, {"target_n": 26}, NOW)[0] == "ok"
    assert dropout_projection(30, 30, 7, 14, {"target_n": 30}, NOW)[0] == "warning"
    assert dropout_projection(30, 30, 7, 14, {"target_n": 40}, NOW)[0] == "broken"


# ---- test_validity
def test_validity_ok():
    state, d = validity({"A": 15, "B": 15}, {"A": 15, "B": 15}, 7, 14, {}, NOW)
    assert state == "ok" and d["applicable"] is True
    assert d["projected_A"] == 15 and d["min_n_per_group"] == 12


def test_validity_boundaries():
    # no loss: projected == active. 12 -> warning (<13.2), 13.2+ ok, 11 broken
    assert validity({"A": 12, "B": 12}, {"A": 12, "B": 12}, 5, 10, {}, NOW)[0] == "warning"
    assert validity({"A": 14, "B": 14}, {"A": 14, "B": 14}, 5, 10, {}, NOW)[0] == "ok"
    state, d = validity({"A": 15, "B": 11}, {"A": 15, "B": 11}, 5, 10, {}, NOW)
    assert state == "broken" and d["threatened_group"] == "B"


def test_validity_override():
    assert validity({"A": 15, "B": 15}, {"A": 15, "B": 15}, 7, 14, {"min_n_per_group": 20}, NOW)[0] == "broken"


# ---- demo arithmetic from the contract
def _demo(b_stopped):
    b_active = 15 - b_stopped
    groups = _g(15, 15, 15, 15, b_active, b_active)
    drop = dropout_projection(30, 15 + b_active, 7, 14, {"target_n": 26}, NOW)
    valid = validity({"A": 15, "B": 15}, {"A": 15, "B": b_active}, 7, 14, {}, NOW)
    return group_balance(groups, {}, NOW), drop, valid


def test_demo_baseline_all_ok():
    gb, drop, valid = _demo(0)
    assert gb[0] == drop[0] == valid[0] == "ok"


def test_demo_inject_all_broken():
    gb, drop, valid = _demo(6)
    assert gb[0] == "broken"
    assert drop[0] == "broken" and round(drop[1]["projected_completers"]) == 18
    assert valid[0] == "broken" and round(valid[1]["projected_B"]) == 3
    assert valid[1]["threatened_group"] == "B"


def test_details_json_serialisable():
    gb, drop, valid = _demo(6)
    for _, d in (gb, drop, valid,
                 band_contact(_band((10, False)), {}, NOW),
                 non_wear_motion(_still(), {}, NOW),
                 data_gap(ago(40), "active", {}, NOW)):
        json.dumps(d)
