"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { navGo } from "@/lib/busy";

/**
 * Photo view navigation.
 * Keyboard: ← / → previous / next, Esc back to the grid.
 * Touch: swipe left / right on the photo for next / previous, swipe down to go back.
 */
export function KeyNav({ prev, next, back }: { prev?: string; next?: string; back: string }) {
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.tagName === "SELECT") return;
      if (e.key === "ArrowLeft" && prev) navGo(router, prev);
      if (e.key === "ArrowRight" && next) navGo(router, next);
      if (e.key === "Escape") navGo(router, back);
    };

    let start: { x: number; y: number; t: number } | null = null;
    const onStart = (e: TouchEvent) => {
      const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
      if (e.touches.length !== 1 || zoomed || !(e.target as HTMLElement).closest(".media")) { start = null; return; }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.x, dy = e.changedTouches[0].clientY - start.y;
      const quick = Date.now() - start.t < 700;
      start = null;
      if (!quick) return;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0 && next) navGo(router, next);
        if (dx > 0 && prev) navGo(router, prev);
      } else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5 && window.scrollY < 10) {
        navGo(router, back);
      }
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchend", onEnd);
    };
  }, [prev, next, back, router]);
  return null;
}
