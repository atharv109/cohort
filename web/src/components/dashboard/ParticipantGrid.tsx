import { memo, useCallback, useMemo, useRef, useState } from "react";
import type { Overview, Participant } from "@/lib/api";
import { StateMark } from "@/components/ui/StateMark";
import { naturalCompare } from "./format";
import { RelativeTime } from "./live";
import { ValidDaysStrip } from "./ValidDaysStrip";

/** Live joiners first, then the seeded cohort in label order. */
export function sortParticipants(list: Participant[]): Participant[] {
  return [...list].sort((a, b) => Number(a.is_seeded) - Number(b.is_seeded) || naturalCompare(a.label, b.label));
}

export const ParticipantGrid = memo(function ParticipantGrid({
  participants, assumptions, selectedId, onSelect,
}: { participants: Participant[]; assumptions: Overview["assumptions"]; selectedId: string | null; onSelect: (id: string) => void }) {
  const validDays = assumptions.find((a) => a.check_type === "valid_days" && a.status === "approved");
  const sorted = useMemo(() => sortParticipants(participants), [participants]);
  const live = participants.filter((p) => !p.is_seeded).length;
  const box = useRef<HTMLDivElement>(null);
  const [stop, setStop] = useState<string | null>(null);
  // Roving tabindex: the grid is one tab stop. It rests on the last focused tile, else the selected one, else the first.
  const tabId = sorted.some((p) => p.id === stop) ? stop : sorted.some((p) => p.id === selectedId) ? selectedId : (sorted[0]?.id ?? null);

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const tiles = Array.from(box.current?.querySelectorAll<HTMLButtonElement>("button[data-tile]") ?? []);
    const i = tiles.indexOf(document.activeElement as HTMLButtonElement);
    if (i < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = Math.min(tiles.length - 1, i + 1);
    else if (e.key === "ArrowLeft") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tiles.length - 1;
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const here = tiles[i].getBoundingClientRect();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      let best = -1;
      let bestDx = Infinity;
      let rowTop: number | null = null;
      // The nearest row in that direction, then the tile in it closest in x.
      for (let k = i + dir; k >= 0 && k < tiles.length; k += dir) {
        const r = tiles[k].getBoundingClientRect();
        if (Math.abs(r.top - here.top) < 4) continue;
        if (rowTop === null) rowTop = r.top;
        if (Math.abs(r.top - rowTop) >= 4) break;
        const dx = Math.abs(r.left - here.left);
        if (dx < bestDx) { bestDx = dx; best = k; }
      }
      next = best;
    }
    if (next < 0) return;
    e.preventDefault();
    tiles[next].focus();
  }, []);
  const onFocus = useCallback((e: React.FocusEvent<HTMLDivElement>) => {
    const id = (e.target as HTMLElement).dataset.tile;
    if (id) setStop(id);
  }, []);

  return (
    <section id="participants" tabIndex={-1} aria-labelledby="grid-h" className="sheet scroll-mt-24 outline-none">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id="grid-h" className="text-lg! font-semibold! tracking-tight">Participants</h2>
        <p className="mono-s muted">{participants.length} enrolled{"  ·  "}{live} live{"  ·  "}select one to chart it</p>
      </header>
      {sorted.length === 0 ? (
        <p className="px-4 py-6 muted">Nobody has joined yet. Open Join by QR and have a participant scan it.</p>
      ) : (
        <div
          ref={box}
          role="group"
          aria-label={`Participants, ${sorted.length} tiles. Arrow keys move between tiles, Home and End jump to the first and last, Enter or Space charts the focused one.`}
          className={validDays ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-1.5 p-3" : "grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-1.5 p-3 sm:grid-cols-[repeat(auto-fill,minmax(104px,1fr))]"}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
        >
          {sorted.map((p) => <Tile key={p.id} p={p} minimum={validDays ? validDays.params.min_valid_days ?? 5 : undefined} selected={selectedId === p.id} tabbable={tabId === p.id} onSelect={onSelect} />)}
        </div>
      )}
    </section>
  );
});

const Tile = memo(function Tile({ p, minimum, selected, tabbable, onSelect }: { p: Participant; minimum?: number; selected: boolean; tabbable: boolean; onSelect: (id: string) => void }) {
  const gone = p.status === "withdrawn" || p.stopped;
  const word = p.status === "withdrawn" ? "Withdrawn" : p.stopped ? "Stopped" : null;
  return (
    <button
        type="button"
        className={`dash-tile ${gone ? "dash-hatch" : ""} w-full`}
        aria-pressed={selected}
        data-gone={gone}
        data-tile={p.id}
        tabIndex={tabbable ? 0 : -1}
        onClick={() => onSelect(p.id)}
      >
        <span className="flex items-baseline gap-1.5">
          <span className="mono text-[15px] font-semibold">{p.label}</span>
          {!p.is_seeded && <span className="mono-s border border-ink px-1 leading-[1.4] text-ink">live</span>}
          <span className="mono-s muted ml-auto!"><span className="sr-only">group </span>{p.group}</span>
        </span>
        {word ? <span className="state text-ink">{word}</span> : <StateMark state={p.state} />}
        {minimum !== undefined && <ValidDaysStrip detail={p.valid_days} minimum={minimum} />}
        <span className="mono-s muted"><RelativeTime iso={p.last_seen} /></span>
      </button>
  );
});
