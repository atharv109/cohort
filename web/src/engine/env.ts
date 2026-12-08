export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const isTouch = () => matchMedia('(hover: none), (pointer: coarse)').matches;
export const isMobile = () => matchMedia('(max-width: 767px)').matches;

// Shared easing vocabulary. Use these names everywhere; never invent per-component curves.
export const ease = {
  out: 'expo.out', // marks printing, text entrances
  inOut: 'expo.inOut', // the paper advancing between pages
  soft: 'power3.out', // small UI
  paper: 'none', // constant-speed paper drift
} as const;
