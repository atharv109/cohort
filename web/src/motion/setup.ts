// Global motion for Cohort: runs once on the client, before the first page initializes.
// Page transition = the paper advances: an ink panel with a red pen line on its leading edge.
import { gsap } from 'gsap';
import { ease, setTransition } from '@/engine';

export function setupMotion() {
  setTransition({
    leave: (c) =>
      gsap
        .timeline()
        .set(c, { autoAlpha: 1 })
        .fromTo(c.querySelector('.curtain__panel'), { xPercent: 100 }, { xPercent: 0, duration: 0.7, ease: ease.inOut }),
    enter: (c) =>
      gsap
        .timeline()
        .to(c.querySelector('.curtain__panel'), { xPercent: -100, duration: 0.7, ease: ease.inOut })
        .set(c, { autoAlpha: 0 }),
  });
}
