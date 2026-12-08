# Cohort Devpost Demo — Review

## Creative direction

Selected storyline: **The breach prints itself.** The film opens on a silent study failure, rewinds the consequence into a months-later reveal, then shows how Cohort turns protocol assumptions into live checks across participant devices and the researcher dashboard.

Alternate directions considered but not produced: **The paper never lies** (more conceptual and abstract) and **Study control room** (more dashboard-forward and feature dense). The selected direction gives the product a sharper problem-to-proof arc within 34 seconds.

## What was checked

- Looked at all six beat frames, all five transition contact sheets, the phone-format review sheet, the participant-stream entrance, and the final end card.
- Measured the full composition with HyperFrames lint and check: no runtime, layout, contrast, or motion failures.
- Verified the local GSAP dependency and deterministic timeline behavior.
- The soundtrack was generated and duration-aligned, but it was not auditioned through speakers in this environment.

## Weakest shot

The participant-stream entrance at approximately 15.3 seconds is intentionally sparse while the device panel resolves. It reads clearly by 15.8 seconds, but with another polish pass I would introduce the telemetry rows a few frames earlier or replace the loading area with a real active sensor trace.

## Retained warnings

The automated craft check flags five instances of supporting telemetry labels below 28 px. These are intentionally secondary instrument texture rather than narrative copy; all required story text remains large and readable. No other warnings were retained.
