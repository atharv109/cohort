# Cohort Video Design Reference

## Overview

Cohort looks like a physical strip-chart recorder: cold ruled paper, precise black ink, continuous traces, and rare red breach marks. Layouts are rectilinear and information-dense without becoming decorative dashboards. The real interface uses broad white paper sheets, thin rules, typographic hierarchy, and status words paired with glyphs.

## Colors

- **Ground**: `#EDF1EF` — cold chart paper.
- **Paper**: `#F6F8F7` — interface sheets and panels.
- **Ink**: `#0B1512` — text, traces, and primary controls.
- **Muted**: `#52625C` — secondary labels.
- **Line**: `rgba(11, 21, 18, 0.16)` — rules and borders.
- **Grid**: `rgba(11, 21, 18, 0.055)` — chart-paper grid.
- **Breach**: `#C4220C` — the only loud color; reserved for failures.
- **Caution**: `#8F5600` — warning state.
- **Healthy**: `#0E6B55` — holding/recovered state.

## Typography

- **Display/body**: Familjen Grotesk in the app; use a bundled geometric grotesk with strong weight contrast in the video.
- **Data**: Martian Mono in the app; use a bundled monospace for timestamps, thresholds, and telemetry.
- Hero statements are 90–150 px, dense and left aligned. Data labels are 20–28 px with wide tracking.

## Elevation

Depth comes from 1 px rules, paper-on-ground contrast, and occasional hard offset shadows. No soft floating cards, glass, glow, or rounded capsules.

## Components

- **Live strip chart**: multiple traces, threshold lines, fixed pen edge, and stamped breach region.
- **Assumption channels**: paired text and state readout with exact protocol parameters.
- **Printed alert slip**: bordered failure explanation with a hard offset shadow.
- **Study setup rail**: numbered three-stage protocol flow.
- **Participant stream panel**: one-handed sensor status and consent path.
- **Research dashboard**: real assumptions, events, group balance, join QR, and export controls.

## Do's and Don'ts

### Do's

- Keep the screen mostly cold paper and black ink.
- Let red arrive only at the breach and payoff.
- Move like paper under a fixed pen: linear advance, precise stamps, no bounce.
- Use the captured product screens as the proof.

### Don'ts

- Do not use neon gradients, glow, particles, glass, or 3D-tilted UI.
- Do not present feature-card grids or bullet slides.
- Do not invent interface labels or metrics.
- Do not make the logo a persistent corner bug.
