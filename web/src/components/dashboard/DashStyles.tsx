// Dashboard-only CSS, inlined because the shared turbopack rule routes every .css file (including
// CSS modules) through the Tailwind loader, which drops module class names. Classes are prefixed dash-.
const CSS = `
/* Dashboard-only styling. Tokens come from globals.css. */


/* A participant tile. ADVANCE verb: a pen bar draws along the bottom edge on hover and focus. */
.dash-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 2px;
  min-height: 68px;
  padding: 7px 8px 9px 8px;
  text-align: left;
  background-color: var(--c-paper);
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  overflow: hidden;
  transition: border-color 0.2s ease-out;
}
.dash-tile::after {
  content: "";
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 3px;
  background: var(--c-fg);
  transform: scaleX(0);
  transform-origin: left;
  transition: transform 0.3s ease-out;
}
.dash-tile[aria-pressed="true"] {
  border-color: var(--c-fg);
  box-shadow: inset 0 0 0 1px var(--c-fg);
}
.dash-tile[aria-pressed="true"]::after { transform: scaleX(1); height: 4px; }
@media (hover: hover) {
  .dash-tile:hover { border-color: var(--c-fg); background-color: color-mix(in srgb, var(--c-paper) 93%, var(--c-fg)); }
  .dash-tile:hover::after { transform: scaleX(1); }
}
.dash-tile:focus-visible { border-color: var(--c-fg); background-color: color-mix(in srgb, var(--c-paper) 93%, var(--c-fg)); }
.dash-tile:focus-visible::after { transform: scaleX(1); }
@media (prefers-reduced-motion: reduce) {
  .dash-tile, .dash-tile::after { transition: none; }
}
.dash-tile[data-gone="true"] { border-style: dashed; }

/* Hatched fill: stopped and withdrawn marks (text always travels with it) */
.dash-day { text-align: center; border: 1px solid var(--c-line); border-radius: var(--radius); color: var(--c-muted); }
.dash-day[data-state="valid"] { background: var(--c-ok); border-color: var(--c-ok); color: var(--c-paper); }
.dash-day[data-state="invalid"] { background: var(--c-caution); border-color: var(--c-caution); color: var(--c-paper); }

.dash-hatch {
  background-image: repeating-linear-gradient(135deg, rgb(11 21 18 / 0.13) 0 1.5px, transparent 1.5px 6px);
}

/* Waiting for an explanation: a pen bar travelling along a ruled line */
.dash-explaining {
  position: relative;
  height: 2px;
  overflow: hidden;
  background: var(--c-line);
}
.dash-explaining::after {
  content: "";
  position: absolute;
  top: 0; bottom: 0; left: 0;
  width: 28%;
  background: var(--c-fg);
  animation: dash-travel 1.6s linear infinite;
}
@keyframes dash-travel {
  from { transform: translateX(-100%); }
  to { transform: translateX(360%); }
}

/* Group balance bars */
.dash-fill {
  position: absolute;
  top: 0; bottom: 0; left: 0;
  background: var(--c-fg);
  transition: width 0.5s cubic-bezier(0.16, 1, 0.3, 1);
}
.dash-stopped {
  position: absolute;
  top: 0; bottom: 0;
  border: 1px solid var(--c-fg);
  border-left-width: 1px;
  transition: left 0.5s cubic-bezier(0.16, 1, 0.3, 1), width 0.5s cubic-bezier(0.16, 1, 0.3, 1);
}

/* Channel strip: the left edge is the pen mark for its state */
.dash-strip {
  position: relative;
  border-bottom: 1px solid var(--c-line);
  border-left: 4px solid var(--c-line);
}
.dash-strip[data-state="broken"] { border-left-color: var(--c-breach); background: rgb(196 34 12 / 0.05); }
.dash-strip[data-state="warning"] { border-left-color: var(--c-caution); }
.dash-strip[data-state="ok"] { border-left-color: var(--c-ok); }

.dash-feed {
  scrollbar-gutter: stable;
}
.dash-feed::after { content: ""; display: block; height: 28px; }
/* Bottom fade: tells the reader there is more paper below */
.dash-fade {
  pointer-events: none;
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 40px;
  background: linear-gradient(to bottom, rgb(246 248 247 / 0), var(--c-paper));
}
`;

export function DashStyles() {
  return <style>{CSS}</style>;
}
