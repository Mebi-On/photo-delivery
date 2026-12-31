"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { beginWork, isBusy, navEnd, navStart, subscribe, useIsBusy } from "@/lib/busy";

/** Starts the progress bar as soon as an in-app link is clicked. */
function isInAppLink(e: MouseEvent): HTMLAnchorElement | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.target === "_blank" || a.hasAttribute("download") || a.hasAttribute("data-no-progress")) return null;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return null;
  if (url.pathname === location.pathname && url.search === location.search) return null; // same page / #hash
  if (url.pathname.startsWith("/api/")) return null; // file downloads
  return a;
}

const DL_COOKIE = "dl_done_";

/**
 * Download forms (POST that returns a file, so the page never changes):
 * the button shows "Preparing…" until the server answers. The server sets a
 * short-lived cookie with our token when the file starts, which ends the wait.
 */
function watchDownload(form: HTMLFormElement, submitter: HTMLElement | null) {
  const token = Math.random().toString(36).slice(2);
  let input = form.querySelector<HTMLInputElement>('input[name="dlToken"]');
  if (!input) { input = document.createElement("input"); input.type = "hidden"; input.name = "dlToken"; form.appendChild(input); }
  input.value = token;
  const btn = submitter instanceof HTMLButtonElement ? submitter : form.querySelector<HTMLButtonElement>("button[type=submit], button:not([type])");
  const done = beginWork();
  const wasDisabled = btn?.disabled ?? false;
  if (btn) { btn.setAttribute("aria-busy", "true"); setTimeout(() => { btn.disabled = true; }); } // after the browser has sent the form
  const started = Date.now();
  const finish = () => {
    clearInterval(timer);
    done();
    if (btn) { btn.removeAttribute("aria-busy"); btn.disabled = wasDisabled; }
    document.cookie = `${DL_COOKIE}${token}=; Max-Age=0; path=/`;
  };
  const timer = setInterval(() => {
    // Done when the file starts arriving, or give up showing it after 2 minutes (the download carries on).
    if (document.cookie.includes(`${DL_COOKIE}${token}=`) || Date.now() - started > 120_000) finish();
  }, 400);
  // A big conversion opens a "preparing" page instead, which ends this page anyway.
  window.addEventListener("pagehide", finish, { once: true });
}

function RouteWatcher() {
  const pathname = usePathname();
  const search = useSearchParams();
  useEffect(() => { navEnd(); }, [pathname, search]);
  return null;
}

/** Thin bar at the top of the window while anything is loading or saving, plus link and download feedback. */
export function PendingUI() {
  const busy = useIsBusy();

  useEffect(() => {
    const onClick = (e: MouseEvent) => { if (isInAppLink(e)) navStart(); };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (form.dataset.download !== undefined && !e.defaultPrevented) watchDownload(form, e.submitter);
    };
    const onPop = () => navStart(); // back/forward
    // The button that started some work shows a spinner until it's done.
    let last: { el: HTMLElement; at: number } | null = null;
    let marked: HTMLElement | null = null;
    const onPress = (e: Event) => {
      const b = (e.target as Element | null)?.closest?.("button, a.btn") as HTMLElement | null;
      if (b) last = { el: b, at: Date.now() };
    };
    let was = isBusy();
    const unsub = subscribe(() => {
      const now = isBusy();
      if (now && !was && last && Date.now() - last.at < 600 && last.el.isConnected && !last.el.hasAttribute("aria-busy")) {
        marked = last.el; marked.setAttribute("aria-busy", "true"); marked.dataset.busyMark = "";
      }
      if (!now && marked) { marked.removeAttribute("aria-busy"); delete marked.dataset.busyMark; marked = null; }
      was = now;
    });
    document.addEventListener("click", onPress, true);
    // Capture phase: runs before Next's <Link> takes over the click.
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit);
    window.addEventListener("popstate", onPop);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit);
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("click", onPress, true);
      unsub();
    };
  }, []);

  // Never leave the bar stuck if a page change is cancelled.
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(navEnd, 20_000);
    return () => clearTimeout(t);
  }, [busy]);

  useEffect(() => {
    document.documentElement.toggleAttribute("data-busy", busy);
  }, [busy]);

  return (
    <>
      <Suspense fallback={null}><RouteWatcher /></Suspense>
      <div className={`top-progress${busy ? " on" : ""}`} role="progressbar" aria-hidden={!busy} aria-label="Loading" />
    </>
  );
}
