import { createHash, randomBytes } from "crypto";

export function newId(prefix = ""): string {
  return prefix + randomBytes(8).toString("base64url");
}

export function newKey(): string {
  return randomBytes(18).toString("base64url");
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function newJoinCode(len = 6): string {
  const bytes = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}

export function hashPin(eventId: string, pin: string): string {
  return createHash("sha256").update(`${eventId}:${pin}`).digest("hex");
}

export function shuffle<T>(arr: T[], rnd: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const EMOJIS = ["🎅", "🤶", "🦌", "⛄", "🎄", "🌟", "🍪", "🔔", "🧦", "🎁", "❄️", "🕯️", "🍭", "🧸", "🐧", "🦉", "🍫", "☕", "🎺", "🛷"];
export const COLORS = ["#e11d48", "#16a34a", "#f59e0b", "#2563eb", "#9333ea", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5", "#0d9488", "#b91c1c"];

export function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function clampStr(s: unknown, max: number): string {
  return String(s ?? "").trim().slice(0, max);
}

export function clampInt(n: unknown, min: number, max: number, fallback: number): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

export function safeUrl(u: unknown): string | undefined {
  const s = clampStr(u, 600);
  if (!s) return undefined;
  try {
    const url = new URL(s.startsWith("http") ? s : `https://${s}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}
