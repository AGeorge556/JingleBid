"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import type { PersonView } from "@/lib/view";

export function Snow({ count = 30 }: { count?: number }) {
  const flakes = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        left: Math.random() * 100,
        dur: 8 + Math.random() * 14,
        delay: -Math.random() * 20,
        size: 8 + Math.random() * 14,
        key: i,
      })),
    [count],
  );
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return (
    <div className="snow" aria-hidden>
      {flakes.map((f) => (
        <i key={f.key} style={{ left: `${f.left}%`, animationDuration: `${f.dur}s`, animationDelay: `${f.delay}s`, fontSize: f.size }}>
          ❄
        </i>
      ))}
    </div>
  );
}

export function Avatar({ p, size = 40, ring }: { p?: Pick<PersonView, "emoji" | "color" | "name">; size?: number; ring?: boolean }) {
  if (!p) return <div style={{ width: size, height: size }} className="rounded-full bg-white/10" />;
  return (
    <div
      title={p.name}
      className={`rounded-full grid place-items-center shrink-0 ${ring ? "ring-4 ring-gold-400" : ""}`}
      style={{ width: size, height: size, background: p.color, fontSize: size * 0.55 }}
    >
      <span aria-hidden>{p.emoji}</span>
    </div>
  );
}

export function Coins({ n, name, big }: { n: number; name?: string; big?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 font-bold text-gold-300 ${big ? "text-2xl" : ""}`}>
      <span aria-hidden>🪙</span>
      {n.toLocaleString()}
      {name ? <span className="font-semibold text-gold-300/70 text-[0.85em] ml-0.5">{name}</span> : null}
    </span>
  );
}

export function Qr({ text, size = 220 }: { text: string; size?: number }) {
  const [src, setSrc] = useState<string>("");
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: size * 2, color: { dark: "#04140d", light: "#fbf7ef" } }).then(setSrc).catch(() => {});
  }, [text, size]);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} width={size} height={size} alt="Scan to join" className="rounded-2xl" />
  ) : (
    <div style={{ width: size, height: size }} className="rounded-2xl bg-white/10" />
  );
}

export function Toast({ msg, onDone, tone = "error" }: { msg: string | null; onDone: () => void; tone?: "error" | "ok" }) {
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(onDone, 3800);
    return () => clearTimeout(t);
  }, [msg, onDone]);
  if (!msg) return null;
  return (
    <div className="fixed left-1/2 -translate-x-1/2 bottom-24 z-50 px-4 w-full max-w-md slide-up" role="status">
      <div className={`rounded-2xl px-4 py-3 font-semibold shadow-2xl ${tone === "error" ? "bg-berry-600 text-white" : "bg-pine-600 text-white"}`}>{msg}</div>
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 bg-black/60 grid place-items-end sm:place-items-center p-0 sm:p-6" onClick={onClose}>
      <div className="card w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto p-5 rounded-b-none sm:rounded-b-[1.25rem] slide-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display text-xl font-semibold">{title}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="block text-xs muted mt-1">{hint}</span> : null}
    </label>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex items-start gap-3 text-left w-full py-2">
      <span className={`mt-0.5 w-11 h-6 rounded-full relative shrink-0 transition ${checked ? "bg-gold-400" : "bg-white/15"}`}>
        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${checked ? "left-5.5" : "left-0.5"}`} />
      </span>
      <span>
        <span className="font-semibold block">{label}</span>
        {hint ? <span className="text-xs muted">{hint}</span> : null}
      </span>
    </button>
  );
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-10 px-6">
      <div className="text-5xl mb-3">{icon}</div>
      <div className="font-display text-lg font-semibold">{title}</div>
      {children ? <div className="muted text-sm mt-1">{children}</div> : null}
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  const [tone, setTone] = useState<"error" | "ok">("error");
  return {
    node: <Toast msg={msg} tone={tone} onDone={() => setMsg(null)} />,
    error: (m: string) => {
      setTone("error");
      setMsg(m);
    },
    ok: (m: string) => {
      setTone("ok");
      setMsg(m);
    },
  };
}

export function Logo({ small }: { small?: boolean }) {
  return (
    <span className={`font-display font-bold tracking-tight ${small ? "text-lg" : "text-2xl"}`}>
      <span aria-hidden>🎁</span> Jingle<span className="text-gold-400">Bid</span>
    </span>
  );
}
