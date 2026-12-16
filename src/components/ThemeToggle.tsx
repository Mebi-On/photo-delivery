"use client";

import { useEffect, useState } from "react";

type Choice = "auto" | "light" | "dark";
const KEY = "theme";
const NEXT: Record<Choice, Choice> = { auto: "light", light: "dark", dark: "auto" };
const LABEL: Record<Choice, string> = { auto: "◐ Auto", light: "☀ Light", dark: "🌙 Dark" };

/** Apply a theme choice to the page. "auto" follows the device. */
export function applyTheme(choice: Choice) {
  const html = document.documentElement;
  if (choice === "auto") html.removeAttribute("data-theme"); else html.setAttribute("data-theme", choice);
}

/** ☀ / 🌙 / ◐ switch: Light → Dark → Auto, remembered on this browser. */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const [choice, setChoice] = useState<Choice>("auto");
  useEffect(() => {
    const saved = (() => { try { return localStorage.getItem(KEY) as Choice | null; } catch { return null; } })();
    const current = document.documentElement.getAttribute("data-theme") as Choice | null;
    setChoice(saved ?? current ?? "auto");
  }, []);
  const change = () => {
    const next = NEXT[choice];
    setChoice(next);
    applyTheme(next);
    try { localStorage.setItem(KEY, next); } catch { /* private mode */ }
  };
  return (
    <button type="button" className={`theme-toggle ${className}`} onClick={change} title="Change theme (Auto follows your device)" aria-label={`Theme: ${choice}`}>
      {LABEL[choice]}
    </button>
  );
}
