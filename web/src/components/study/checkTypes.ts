import type { CheckType } from "@/lib/api";

/** Plain-language names for the check types, and what each one watches. */
export const CHECK_INFO: Record<CheckType, { label: string; watches: string }> = {
  band_contact: {
    label: "Band skin contact",
    watches: "Each wrist band keeps touching skin. Flags a band that has been off for too long.",
  },
  non_wear_motion: {
    label: "Phone motion",
    watches: "The phone is being carried. Flags a phone that has not moved for a whole window.",
  },
  data_gap: {
    label: "Data gaps",
    watches: "Each active participant keeps sending data. Flags a stream that has gone quiet.",
  },
  sampling_rate: {
    label: "Sampling rate",
    watches: "Sensors report at the planned rate. Flags a rate that drifts outside the tolerance.",
  },
  wear_time: {
    label: "Daily wear time",
    watches: "Each participant logs enough valid hours per day so far.",
  },
  valid_days: {
    label: "Valid actigraphy days",
    watches: "Each participant accumulates enough valid recording days for the protocol.",
  },
  group_balance: {
    label: "Group balance",
    watches: "Groups A and B stay close in size and in how many comply.",
  },
  dropout_projection: {
    label: "Dropout projection",
    watches: "Enough participants are projected to finish to match the planned sample.",
  },
  test_validity: {
    label: "Minimum per group",
    watches: "Each group is projected to keep enough participants for the planned test.",
  },
  manual: {
    label: "Manual note",
    watches: "Cohort cannot measure this one from the streams. It stays on the list as a reminder.",
  },
};

/** Labels for threshold keys. Unknown keys fall back to the key itself. */
export const PARAM_LABEL: Record<string, string> = {
  min_seconds: "Seconds off skin",
  threshold: "Motion threshold (g)",
  window_s: "Window (seconds)",
  min_coverage: "Min coverage (0 to 1)",
  max_gap_s: "Max gap (seconds)",
  expected_hz: "Expected rate (Hz)",
  tolerance: "Tolerance (0 to 1)",
  min_hours: "Min hours per day",
  protocol_days: "Protocol days",
  min_valid_days: "Min valid days",
  day_cut_hour: "Day boundary hour (noon = 12)",
  max_offwrist_min: "Max off-wrist per day (min)",
  edge_offwrist_min: "Removal near sleep edge (min)",
  edge_window_min: "Sleep-edge window (min)",
  malfunction_const_min: "Constant readings counted as malfunction (min)",
  wake_count: "Wake threshold (counts per epoch)",
  quiet_epochs: "Quiet epochs merged into sleep",
  min_sleep_h: "Min sleep per night (h)",
  max_gap_points: "Max gap (points)",
  ratio_min: "Min size ratio",
  ratio_max: "Max size ratio",
  target_n: "Target completers",
  min_n_per_group: "Min per group",
};

export function checkInfo(t: string) {
  return CHECK_INFO[t as CheckType] ?? { label: t.replace(/_/g, " "), watches: "A check Cohort does not recognise yet." };
}
