"use client";
// Landing-only motion. Everything is registered through usePage, so the engine reverts it on leave.
// Reduced motion: nothing here runs, the server-rendered frames stay as designed.
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ease, prefersReducedMotion } from "@/engine";
import { usePage } from "@/engine/next";
import { startHeroChart } from "./hero-driver";

gsap.registerPlugin(ScrollTrigger);
const all = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];

export function LandingMotion() {
  usePage(() => {
    if (prefersReducedMotion()) return;
    const stops: (() => void)[] = [];

    const hero = document.querySelector<HTMLElement>("[data-hero-chart]");
    if (hero) stops.push(startHeroChart(hero));

    // 2. Protocol: each assumption is underlined, then its threshold line is drawn.
    const doc = document.querySelector("[data-protocol]");
    if (doc) {
      const tl = gsap.timeline({ scrollTrigger: { trigger: doc, start: "top 78%", once: true } });
      for (let n = 1; n <= 5; n++) {
        const at = (n - 1) * 0.45;
        tl.fromTo(`[data-assume="${n}"]`, { backgroundSize: "0% 2px" }, { backgroundSize: "100% 2px", duration: 0.6, ease: ease.paper }, at);
        tl.fromTo(`[data-line="${n}"]`, { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: ease.paper }, at + 0.1);
      }
    }

    // 3. Streams: the paper passes under the pen, pauses where the check fires, and prints the breach.
    all("[data-strip]").forEach((strip) => {
      const wipe = strip.querySelector<HTMLElement>("[data-wipe]")!;
      const edge = strip.querySelector<HTMLElement>("[data-wipe-pen]")!;
      const marks = [...strip.querySelectorAll("[data-print-mark]")];
      const bx = parseFloat(strip.dataset.breachAt || "600") / 600;
      const stop = Math.min(1, bx + 0.012);
      const p = { v: 0 };
      const apply = () => {
        wipe.style.clipPath = `inset(0% ${((1 - p.v) * 100).toFixed(2)}% 0% 0%)`;
        edge.style.left = `${(p.v * 100).toFixed(2)}%`;
      };
      gsap.set(marks, { autoAlpha: 0 });
      apply();
      const tl = gsap.timeline({ scrollTrigger: { trigger: strip, start: "top 80%", once: true } });
      tl.set(edge, { autoAlpha: 1 })
        .to(p, { v: stop, duration: stop * 2.2, ease: ease.paper, onUpdate: apply })
        .fromTo(marks, { autoAlpha: 0, y: -5 }, { autoAlpha: 1, y: 0, duration: 0.35, ease: ease.out, stagger: 0.08 })
        .to(p, { v: 1, duration: (1 - stop) * 2.2 + 0.2, ease: ease.paper, onUpdate: apply }, "+=0.15")
        .to(edge, { autoAlpha: 0, duration: 0.3, ease: ease.soft })
        .set(wipe, { clearProps: "clipPath" });
      if (window.innerWidth < 700) tl.timeScale(2);
    });

    // 4. The alert prints top to bottom, like a receipt.
    const slip = document.querySelector("[data-alert]");
    if (slip) {
      const rows = slip.querySelectorAll("[data-row]");
      gsap.timeline({ scrollTrigger: { trigger: slip, start: "top 78%", once: true } })
        .fromTo(slip, { autoAlpha: 0, scale: 1.06 }, { autoAlpha: 1, scale: 1, duration: 0.35, ease: ease.out })
        .fromTo(rows, { clipPath: "inset(0 0 100% 0)" }, { clipPath: "inset(0 0 0% 0)", duration: 0.5, ease: ease.paper, stagger: 0.28, clearProps: "clipPath" }, 0.25);
    }

    return () => stops.forEach((s) => s());
  });
  return null;
}
