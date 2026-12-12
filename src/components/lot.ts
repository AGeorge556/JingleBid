import type { LiveLotView } from "@/lib/view";

export type ClientPhase = "open" | "once" | "twice" | "thrice" | "closing" | "sold" | "passed";

export const PHASE_LABEL: Record<ClientPhase, string> = {
  open: "Bidding open",
  once: "Going once…",
  twice: "Going twice…",
  thrice: "Going three times…",
  closing: "Closing…",
  sold: "SOLD!",
  passed: "No bids",
};

export function lotClock(lot: LiveLotView, now: number) {
  if (lot.settledAt) {
    return {
      phase: (lot.outcome === "sold" ? "sold" : "passed") as ClientPhase,
      stepLeft: 0,
      stepFrac: 1,
      untilNext: lot.nextAt ? Math.max(0, lot.nextAt - now) : undefined,
      untilEnd: 0,
    };
  }
  if (now >= lot.endAt) return { phase: "closing" as ClientPhase, stepLeft: 0, stepFrac: 1, untilEnd: 0 };
  const e = now - lot.base;
  if (e < 0) {
    // waiting for the first bid: the "open" step is longer
    const openLen = lot.base + lot.step - lot.startedAt;
    const left = lot.base + lot.step - now;
    return { phase: "open" as ClientPhase, stepLeft: left, stepFrac: 1 - left / openLen, untilEnd: lot.endAt - now };
  }
  const idx = Math.min(3, Math.floor(e / lot.step));
  const within = e - idx * lot.step;
  return {
    phase: (["open", "once", "twice", "thrice"] as ClientPhase[])[idx],
    stepLeft: lot.step - within,
    stepFrac: within / lot.step,
    untilEnd: lot.endAt - now,
  };
}
