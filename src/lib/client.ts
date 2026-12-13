"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EventView, Unchanged } from "./view";

export const keyStore = {
  get(code: string, kind: "k" | "a"): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(`jb:${code.toUpperCase()}:${kind}`);
  },
  set(code: string, kind: "k" | "a", v: string) {
    localStorage.setItem(`jb:${code.toUpperCase()}:${kind}`, v);
    const list = keyStore.events();
    if (!list.includes(code.toUpperCase())) {
      list.unshift(code.toUpperCase());
      localStorage.setItem("jb:events", JSON.stringify(list.slice(0, 20)));
    }
  },
  clear(code: string, kind: "k" | "a") {
    localStorage.removeItem(`jb:${code.toUpperCase()}:${kind}`);
  },
  events(): string[] {
    try {
      return JSON.parse(localStorage.getItem("jb:events") || "[]");
    } catch {
      return [];
    }
  },
};

/** Reads ?k= / ?a= from the URL once, saves them, and strips them from the address bar. */
export function useKeys(code: string) {
  const [keys, setKeys] = useState<{ k: string | null; a: string | null; ready: boolean }>({ k: null, a: null, ready: false });
  useEffect(() => {
    const url = new URL(window.location.href);
    const k = url.searchParams.get("k");
    const a = url.searchParams.get("a");
    if (k) keyStore.set(code, "k", k);
    if (a) keyStore.set(code, "a", a);
    if (k || a) {
      url.searchParams.delete("k");
      url.searchParams.delete("a");
      window.history.replaceState(null, "", url.toString());
    }
    setKeys({ k: keyStore.get(code, "k"), a: keyStore.get(code, "a"), ready: true });
  }, [code]);
  const update = useCallback(
    (kind: "k" | "a", v: string | null) => {
      if (v) keyStore.set(code, kind, v);
      else keyStore.clear(code, kind);
      setKeys((s) => ({ ...s, [kind]: v }));
    },
    [code],
  );
  return { ...keys, update };
}

export interface UseEventOpts {
  k?: string | null;
  a?: string | null;
  tv?: boolean;
  enabled?: boolean;
}

export function useEvent(code: string, opts: UseEventOpts) {
  const [view, setView] = useState<EventView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number>(0);
  const offset = useRef(0); // server time - local time
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);
  const latestVersion = useRef(0);
  const stamp = useRef(""); // what we already have, so the server can answer "unchanged"

  const accept = useCallback((v: EventView | Unchanged, sentAt: number) => {
    const rtt = Date.now() - sentAt;
    const est = v.now + rtt / 2 - Date.now();
    // smooth the offset, but jump on first sample
    offset.current = latestVersion.current === 0 ? est : offset.current * 0.7 + est * 0.3;
    setError(null);
    if ("unchanged" in v) return;
    latestVersion.current = Math.max(latestVersion.current, v.version);
    stamp.current = v.stamp;
    setView(v);
  }, []);

  const qs = useCallback(() => {
    const p = new URLSearchParams();
    if (opts.k) p.set("k", opts.k);
    if (opts.a) p.set("a", opts.a);
    if (opts.tv) p.set("tv", "1");
    return p.toString();
  }, [opts.k, opts.a, opts.tv]);

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    const sentAt = Date.now();
    try {
      const r = await fetch(`/api/e/${code}?${qs()}&have=${stamp.current}`, { cache: "no-store" });
      const j = await r.json();
      setStatus(r.status);
      if (!r.ok) setError(j.error || "Couldn't load the event.");
      else accept(j as EventView | Unchanged, sentAt);
    } catch {
      setError("Connection lost. Retrying…");
    } finally {
      inflight.current = false;
    }
  }, [code, qs, accept]);

  const enabled = opts.enabled !== false;
  const live = view && (view.auction.status === "running" || view.auction.status === "finale" || view.tvScene === "reveal");
  // the room watches the TV, so it hears about a bid first; it's one screen, so that costs little
  const interval = !enabled ? 0 : opts.tv ? (live ? 400 : 800) : live ? 800 : 4000;

  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    const loop = async () => {
      if (stop) return;
      if (typeof document === "undefined" || !document.hidden) await refresh();
      timer.current = setTimeout(loop, interval);
    };
    loop();
    return () => {
      stop = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [enabled, interval, refresh]);

  const act = useCallback(
    async (action: Record<string, unknown> & { type: string }): Promise<{ ok: boolean; error?: string; status?: number; result?: Record<string, unknown> }> => {
      const sentAt = Date.now();
      try {
        const r = await fetch(`/api/e/${code}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ k: opts.k, a: opts.a, tv: opts.tv, action }),
        });
        const j = await r.json();
        if (!r.ok) return { ok: false, error: j.error || "That didn't work.", status: r.status };
        accept(j.view, sentAt);
        return { ok: true, result: j.result };
      } catch {
        return { ok: false, error: "Connection lost. Try again." };
      }
    },
    [code, opts.k, opts.a, opts.tv, accept],
  );

  return { view, error, status, act, refresh, serverNow: () => Date.now() + offset.current };
}

/** Starts the auction. If someone would go home without a gift, the host sees who and decides. */
export async function startAuction(act: ReturnType<typeof useEvent>["act"]) {
  const r = await act({ type: "startAuction" });
  if (r.status !== 409) return r;
  return confirm(`${r.error}\n\nStart the auction anyway?`) ? act({ type: "startAuction", anyway: true }) : { ok: true };
}

/** Re-renders every `ms` so countdowns move smoothly. */
export function useTicker(ms = 200) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function fmtTime(at: number) {
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function countdownParts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
