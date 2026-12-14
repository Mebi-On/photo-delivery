"use client";

import { useEffect, useRef } from "react";

/**
 * Gentle stretch-and-spring at the top and bottom of the page, for browsers that
 * don't bounce on their own (e.g. Chrome/Edge on Windows with a mouse wheel).
 * Apple devices and phones keep their built-in bounce; nothing happens there.
 * Off when the device's "Reduce motion" setting is on.
 */
export function Bounce({ children }: { children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const apple = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    const touchOnly = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (apple || touchOnly) return; // built-in bounce/stretch already

    const MAX = 70;
    let offset = 0;
    let release: ReturnType<typeof setTimeout> | null = null;

    const springBack = () => {
      if (offset === 0) return;
      offset = 0;
      el.style.transition = "transform .5s cubic-bezier(.2, 1.4, .4, 1)";
      el.style.transform = "translateY(0)";
      // Drop the transform afterwards so fixed elements (bottom bar, notices) behave normally.
      const done = () => { el.style.transition = ""; el.style.transform = ""; el.removeEventListener("transitionend", done); };
      el.addEventListener("transitionend", done);
    };

    const onWheel = (e: WheelEvent) => {
      if (reduce.matches || e.ctrlKey) return; // ctrl+wheel is zoom
      const s = document.scrollingElement ?? document.documentElement;
      const atTop = s.scrollTop <= 0;
      const atBottom = s.scrollTop + window.innerHeight >= s.scrollHeight - 1;
      const pushing = (atTop && e.deltaY < 0) || (atBottom && e.deltaY > 0);
      if (!pushing) { springBack(); return; }
      // Resistance grows as it stretches further.
      offset += (-e.deltaY * 0.3) * (1 - Math.abs(offset) / MAX);
      offset = Math.max(-MAX, Math.min(MAX, offset));
      el.style.transition = "transform .08s linear";
      el.style.transform = `translateY(${offset.toFixed(1)}px)`;
      if (release) clearTimeout(release);
      release = setTimeout(springBack, 120);
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    return () => { window.removeEventListener("wheel", onWheel); if (release) clearTimeout(release); };
  }, []);

  return <div id="bounce-root" ref={root}>{children}</div>;
}
