"use client";
import { useCallback, useRef, useState } from "react";

/** Width of an element via ResizeObserver (first size at once, later ones once per frame), as a callback ref (Recharts needs numbers, not 100%). */
export function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [width, setWidth] = useState(0);
  const cleanup = useRef<(() => void) | null>(null);
  const ref = useCallback((el: T | null) => {
    cleanup.current?.();
    cleanup.current = null;
    if (!el) return;
    let raf = 0;
    let first = true;
    let latest = 0;
    const ro = new ResizeObserver(([entry]) => {
      latest = Math.floor(entry.contentRect.width);
      if (first) { first = false; setWidth(latest); return; }
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; setWidth(latest); });
    });
    ro.observe(el);
    cleanup.current = () => { ro.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return [ref, width];
}
