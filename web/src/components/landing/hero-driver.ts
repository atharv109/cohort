// The hero driver: ONE variable (paper time t) fans out to the paper, the pens, the clock and the
// state flags. Runs on the GSAP ticker only, pauses off screen, and starts at the poster frame so
// nothing jumps after first paint. Not started under reduced motion (the poster stays).
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ease } from "@/engine";
import { H, T_BREACH, T_END, T_POSTER, TW, V, clockAt, penY, type LaneId } from "./chart-data";

gsap.registerPlugin(ScrollTrigger);

export function startHeroChart(root: HTMLElement) {
  const lanes = [...root.querySelectorAll<HTMLElement>("[data-lane]")].map((el) => ({
    el,
    id: el.dataset.lane as LaneId,
    paper: el.querySelector<HTMLElement>("[data-paper]")!,
    pen: el.querySelector<HTMLElement>("[data-pen]")!,
    fade: el.querySelector<HTMLElement>("[data-fade]")!,
  }));
  const a3 = lanes.find((l) => l.id === "a3")!;
  const mark = root.querySelector<SVGPathElement>("[data-mark]")!;
  const clock = root.querySelector<HTMLElement>("[data-clock]")!;
  const slip = root.querySelector<HTMLElement>("[data-slip]")!;
  const idle = root.querySelector<HTMLElement>("[data-idle]")!;
  const fadeTargets = [...lanes.flatMap((l) => [l.fade, l.pen]), slip, idle];

  let t = T_POSTER;
  let broken = true; // the poster is the breach frame
  let resetting = false;
  let clockText = clock.textContent ?? "";

  const setBroken = (on: boolean) => {
    broken = on;
    a3.el.dataset.state = on ? "broken" : "ok";
  };

  function breach() {
    setBroken(true);
    gsap.fromTo(mark, { strokeWidth: 7 }, { strokeWidth: 2.4, duration: 0.35, ease: ease.out }); // the press
    gsap.to(idle, { autoAlpha: 0, duration: 0.2, ease: ease.soft });
    gsap.fromTo(slip, { autoAlpha: 0, scale: 1.06 }, { autoAlpha: 1, scale: 1, duration: 0.35, ease: ease.out, delay: 0.6 });
  }

  function reset() {
    if (resetting) return;
    resetting = true;
    gsap.to(fadeTargets, {
      autoAlpha: 0, duration: 0.6, ease: ease.soft,
      onComplete() {
        t = 0;
        setBroken(false);
        gsap.set(slip, { autoAlpha: 0 });
        gsap.to([...lanes.flatMap((l) => [l.fade, l.pen]), idle], {
          autoAlpha: 1, duration: 0.9, ease: ease.soft,
          onComplete() { resetting = false; },
        });
      },
    });
  }

  const tick = (_time: number, delta: number) => {
    // ScrollTrigger can invoke the callback during teardown without a delta: never let that poison t.
    if (!Number.isFinite(delta)) return;
    t += Math.min(delta, 64) / 1000; // a stalled frame never jumps the paper
    for (const l of lanes) {
      l.paper.style.transform = `translate3d(${((-V * t) / TW * 100).toFixed(3)}%,0,0)`; // compositor only
      l.pen.style.transform = `translate3d(0,${((penY(l.id, t) / H) * 100).toFixed(3)}%,0)`; // compositor only
    }
    const c = clockAt(t);
    if (c !== clockText) { clockText = c; clock.textContent = c; }
    if (!broken && t >= T_BREACH) breach();
    if (t >= T_END) reset();
  };

  // Idle input = the paper advancing. Active only while the chart is on screen.
  const st = ScrollTrigger.create({
    trigger: root,
    start: "top bottom",
    end: "bottom top",
    onToggle: (self) => (self.isActive ? gsap.ticker.add(tick) : gsap.ticker.remove(tick)),
  });

  return () => {
    gsap.ticker.remove(tick);
    st.kill();
  };
}
