import type { ValidDaysDetail } from "@/lib/api";

export function ValidDaysStrip({ detail, minimum }: { detail: ValidDaysDetail | null; minimum: number }) {
  const days = detail?.days ?? [];
  const projected = detail?.projected ?? 0;
  const pace = Number.isInteger(projected) ? String(projected) : projected.toFixed(1);
  const label = `${detail?.valid_so_far ?? 0} of ${detail?.days_completed ?? 0} valid - on pace for ${pace} of ${detail?.min_valid_days ?? minimum} needed${detail?.cannot_reach ? " - cannot reach" : ""}`;
  return (
    <span className="flex flex-col gap-1 py-1">
      <span className="grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }, (_, i) => {
          const day = days[i];
          const status = day ? (day.valid ? "valid" : "invalid") : "not-yet";
          const note = day?.note || (day ? "Valid day" : "Not yet completed");
          return (
            <span key={i} className="dash-day mono-s" data-state={status} title={note}>
              <span aria-hidden="true">{i + 1}</span>
              <span className="sr-only">Day {i + 1}: {status}, {note}. </span>
            </span>
          );
        })}
      </span>
      <span className="mono-s muted leading-snug">{label}</span>
      {detail?.alert && <span className="mono-s leading-snug">{detail.alert}</span>}
    </span>
  );
}
