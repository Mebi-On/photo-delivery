"use client";

import { useEffect, useState } from "react";

/** True on devices used by touch (phones, tablets without a mouse/trackpad). */
export function useTouchMode(): boolean {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(hover: none) and (pointer: coarse)");
    const update = () => setTouch(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return touch;
}
