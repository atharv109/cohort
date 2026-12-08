# Cohort Devpost Demo Storyboard

**Format:** 1920×1080, 34 seconds
**Audio:** Original electronic/mechanical underscore + paper ticks + breach impact; no voiceover
**Style basis:** DESIGN.md

## Asset audit

| Asset | Beat | Role |
|---|---|---|
| `assets/screens/landing.png` | 1, 6 | Signature strip-chart world and end card |
| `assets/screens/setup.png` | 3 | Real protocol setup proof |
| `assets/screens/participant.png` | 4 | Real participant streaming proof |
| `assets/screens/dashboard.png` | 5 | Real researcher dashboard payoff |
| `assets/screens/studies.png` | 3 | Study index transition layer |

## Beat 1 — The breach (0–5s)

World: close enough to the chart that the UI becomes landscape. A black signal advances immediately, pierces a red threshold, and the red failure region stamps into place. Large copy lands only after the breach: “Your study can fail quietly.”

Assets: `landing.png`, enlarged and cropped to the chart. Techniques: Ken Burns crop, animated SVG-like trace overlay, kinetic stamp typography. Transition: red threshold expands vertically into a paper cut.

## Beat 2 — Months later (5–9s)

World: the chart rolls forward unnaturally fast; date ticks and paper marks race past while the failure remains. “And tell you months later” locks to the fixed pen edge. Techniques: velocity typography, ruled-paper parallax, hard timecode counter. Transition: a thick black rule wipes to the setup screen.

## Beat 3 — Protocol to checks (9–15s)

World: the real New Study screen enters full frame, then the camera punches into the three-stage rail. “Upload the protocol” becomes “Assumptions become live checks” as ruled lines draw across the frame. Assets: `setup.png`, `studies.png`. Techniques: screenshot camera move, line drawing, morphing labels. Transition: the final rule becomes a live sensor line.

## Beat 4 — The trace stays alive (15–20s)

World: participant phone view on a broad paper field, with telemetry packets printing beside it: PHONE MOTION, BAND CONTACT, HEART RATE. “Phones and bands keep the trace moving.” Assets: `participant.png`. Techniques: device crop, data packet cascade, moving trace. Transition: packets converge into the dashboard grid.

## Beat 5 — Catch it now (20–28s)

World: the real dashboard fills the frame. Camera pushes from the title to assumption channels, then whips to the alert feed and red Inject control. Copy: “Every five seconds” then “The alert prints now.” Assets: `dashboard.png`. Techniques: crop/pan, focus frames, red printed alert overlay. Transition: alert slip grows to full paper.

## Beat 6 — Save the dataset (28–34s)

World: the alert slip resolves back into the clean landing chart. “Fix the study before you lose the dataset.” The trace draws the Cohort pulse mark, then the wordmark and “Live checks for sensor studies” hold for 2.2 seconds. Assets: `landing.png`. Techniques: line draw, physical stamp, end-card wipe.

## Production architecture

```
devpost-film/
├── index.html
├── DESIGN.md
├── SCRIPT.md
├── STORYLINES.md
├── STORYBOARD.md
├── SPEC.md
├── assets/screens/*.png
├── assets/audio/bed.wav
└── compositions/
    ├── beat-1.html
    ├── beat-2.html
    ├── beat-3.html
    ├── beat-4.html
    ├── beat-5.html
    └── beat-6.html
```
