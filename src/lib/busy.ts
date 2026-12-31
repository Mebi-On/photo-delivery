"use client";
/**
 * App-wide "something is happening" state, so every click gets visible feedback
 * even when the server is slow. Anything in progress (a page loading, a save, a
 * download being prepared) adds itself here; the top progress bar shows while
 * anything is pending.
 */
import { useEffect, useSyncExternalStore } from "react";

let count = 0;
let navigating = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export const isBusy = () => count > 0 || navigating;

/** Mark one piece of work as started; call the returned function when it's done. */
export function beginWork(): () => void {
  count++; emit();
  let done = false;
  return () => { if (!done) { done = true; count--; emit(); } };
}

/** A page change has started (link click, router.push). Ends when the new page shows. */
export function navStart() { if (!navigating) { navigating = true; emit(); } }
export function navEnd() { if (navigating) { navigating = false; emit(); } }

/** Show the progress bar while `active` is true (e.g. a transition's `pending`). */
export function useBusy(active: boolean) {
  useEffect(() => (active ? beginWork() : undefined), [active]);
}

export function useIsBusy(): boolean {
  return useSyncExternalStore(subscribe, isBusy, () => false);
}

/** router.push with the progress bar shown straight away. */
export function navGo(router: { push: (href: string) => void }, href: string) {
  if (href !== location.pathname + location.search) navStart();
  router.push(href);
}
