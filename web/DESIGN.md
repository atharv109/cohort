# Cohort web: design record

Stack: Next.js 16 (App Router, TypeScript), Tailwind v4 (tokens via `@theme`), GSAP + Lenis motion
engine (landing only for smooth scroll), Recharts for data charts, `@auth0/nextjs-auth0` v4.
Reason: the spec names Next + Tailwind + Recharts + Auth0, and the app has auth, forms and live data.

## Brief
- Subject: Cohort, a monitor for wearable and phone-sensor studies. Reads a protocol, turns each
  assumption into a live check, alerts the researcher when one breaks.
- Audience: researchers (staff dashboard), study participants on phones (join and stream), judges at
  a hackathon (landing page, QR code, live demo).
- Job: win the demo. The landing must make the idea legible in 3 seconds. The dashboard must
  read at a glance on a projector. The participant pages must work one-handed on a phone.

## Concept card
Idea:        The site is a strip-chart recording. A pen trace runs across ruled paper, each assumption of a
             study is a threshold line across it, and when the trace crosses a line the paper prints what broke.
Metaphor:    A strip-chart recorder (polygraph, seismograph, ECG): paper moves at constant speed under a
             fixed pen. Thresholds are drawn on the paper. Alarms are printed marks.
Anchor:      Cohort's checks are thresholds on continuous streams (phone motion std < 0.006 g for 60 s,
             skin contact off for 5 s, group shares more than 20 points apart). The product IS the strip chart.
Signature:   Hero: the pen draws live. Three assumption lines are labeled in the margin. The trace drifts,
             then Group B's line crosses assumption 3; the line goes breach red, a red tick prints on the
             paper and a margin slip prints the explanation. It loops (idle input = paper advancing).
Emotion:     Calm instrumentation, then one precise jolt.
Motion verb: ADVANCE. Things move like paper under a pen: steady, linear drift; marks print (a quick press
             with a tiny settle); nothing bounces. Easing: `none` for paper, `expo.out` for marks.
Screenshot:  The trace piercing the third threshold in red with the printed slip beside it.

## Palette (roles)
- ground   #EDF1EF  cold chart paper (not cream)
- paper    #F6F8F7  a sheet lying on the ground (panels)
- ink      #0B1512  pen, text, primary fills
- muted    #52625C  secondary text (AA on ground and paper)
- line     rgb(11 21 18 / .16) hairlines; grid rgb(11 21 18 / .055) paper rulings
- breach   #C4220C  broken state, the only loud color; used rarely and only for failure
- caution  #8F5600  warning state (AA on ground)
- ok       #0E6B55  healthy state, small marks only
- curtain  ink
State is never color alone: every state has a glyph (check, bang, cross) and a word.

## Type
- Display and text: Familjen Grotesk (Google). Display tracking -0.035em at the largest sizes, leading 0.92.
- Data: Martian Mono (Google). Readouts, timestamps, thresholds, labels on charts. Tabular figures.
- Scale: `--t-mega` hero, `--t-xl`, `--t-l`, `--t-m`, `--t-body`, `--t-s`, `--t-xs` (see globals.css).
- App screens use 15px body, 12 to 13px mono labels. Landing uses the fluid display scale.

## Grid, rhythm, shape
- 12 columns, `--gutter` fluid. Left margin column holds "paper margin" marks (time ticks, channel labels).
- Rulings: `.paper` class paints a major/minor grid. Panels sit on it as lighter sheets.
- One radius rule: 2px (`--radius`). No pills, no soft shadows. Elevation = 1px line + a hard 4px offset
  shadow only on printed slips.

## Motion language
- Page transition: the paper advances. A full-height ink panel slides in from the right (leave), the next
  page is revealed as the panel exits left (enter). 0.7 s each way, `expo.inOut`.
- Primary buttons: "ink sweep". A pen bar sweeps left to right behind the label on hover and focus, label
  flips to paper color. Reduced motion: instant flip. One treatment for all primary buttons.
- Nav and utility links: underline draws left to right. Inline body links keep a resting underline.
- Printed marks (alerts, events, new assumptions): scale 1.06 to 1 and opacity 0 to 1 in 0.35 s, `expo.out`.
- Idle: the hero pen trace and the dashboard "live" tick keep advancing at rest. Off screen they pause;
  under reduced motion the chart is frozen on a composed frame.

## Composition plan (landing)
1. Hero: full-viewport strip chart. Headline overprints the chart at left (display type, 3 lines).
   ```
   [Cohort]                                        [Sign in]
   Your study rests      ─────────────────  ~~~~/\~~~~~  A1 wear >= 10 h/day
   on assumptions.       ─────────────────  ~~~~~~~\/~~~  A2 groups within 20 pts
   Cohort checks them    ━━━━━━━━━━━━━━━━━━ ~~~~~~~~~/\~  A3 enough finish   [BROKEN 14:02]
   every five seconds.                       slip: "Group B ..."
   ```
2. "Read the protocol": split layout. Left: a protocol paragraph with assumption sentences underlined and
   numbered in the margin. Right: the same assumptions as threshold lines.
3. "Watch the streams": three channel strips (band skin contact, phone motion, group balance) each with
   its threshold, showing the named demo failures (band off, phone on a table, dropout in group B).
4. "Know what it threatens": a printed alert slip, full width, with the Gemini-style explanation format
   (what broke and since when, which planned analysis, the usual fix).
5. "Export the clean dataset": two short facts and the deviation log. Ends in the CTA.
6. Footer: huge wordmark set on the chart with a flat trace; links; colophon; ethics line.
   404: a chart with the pen off the paper, "No trace here."

## Genericness test
A generic model given "dashboard for study monitoring" lands on dark mode, purple glow, card grid, heart
icon. Changed: cold light paper, no cards (sheets and strips), one red used only for failure, a pen trace
instead of stock charts, mono data voice.

## Decisions on idle and loader
- No loader: the app opens straight onto content. LCP is HTML text.
- Idle motion: hero trace and dashboard live indicator run on the single GSAP ticker. Quiet pages
  (consent, forms) stay still, written down here as a decision.
- Smooth scroll (Lenis) only when the first page is the landing. App screens use native scroll.

- The 404 is quiet by decision (a chart with the pen lifted off the paper). The landing hero chart is the
  only idle-motion system on the public site; the dashboard has a live indicator and nothing else moving.
- Hero pen and paper move by transform only (compositor), never by SVG attribute writes: attribute writes
  repainted the whole overlay and dropped throttled-phone FPS from the 40s to 14.

## Engineering notes
- Tailwind layers: global resets live in `@layer base` and the primitives (.btn, .draw, .field, ...) in
  `@layer components`, so a utility on the same element (mt-6, text-xl, min-h-11) always wins.
- Tailwind runs through the Turbopack rule scoped to `globals.css` only; CSS modules and plain CSS are untouched.
- Auth links go through `src/lib/authLinks.ts`: with login disabled (local dev) "Sign in" goes straight to
  the dashboard and "Log out" is hidden, because Auth0's /auth/* routes only exist when auth is enabled.
- Parallel builds use `NEXT_DIST_DIR` so teammates (or agents) never share a `.next` folder.

## Routes
- `/` landing (site group)
- `/dashboard` redirects to the first study; `/dashboard/[studyId]` staff dashboard
- `/study/new` study form, protocol upload, assumption review
- `/join/[code]` consent; `/p` participant streaming page
- 404 designed.

## Backend contract
Typed client in `src/lib/api.ts`; response shapes mirror `api/main.py`. Staff routes send an Auth0 access
token. `NEXT_PUBLIC_AUTH_DISABLED=true` skips login (local dev, matches backend `AUTH_DISABLED`).
