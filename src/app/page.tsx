"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo, Snow, useToast, Field } from "@/components/ui";
import { keyStore } from "@/lib/client";

const FEATURES = [
  ["🎲", "Blind or classic draw", "Draw a person, or just “a guy” / “a girl”. Set who can't draw whom."],
  ["📝", "Wishlists", "Links, prices, sizes, allergies. Reserve a wish without the owner knowing."],
  ["📺", "Self-running TV auction", "Numbered mystery gifts, bids from phones, going once, twice, SOLD."],
  ["🪙", "Earn your coins", "Start with coins, win more in party games, spend them on gifts."],
  ["🤝", "Everyone gets a gift", "One win each, no bidding on your own gift, nobody goes home empty-handed."],
  ["✉️", "Santa mail", "Anonymous messages between you and your Secret Santa."],
];

export default function Home() {
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<string[]>([]);
  useEffect(() => setMine(keyStore.events()), []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await fetch("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, hostName: host }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      keyStore.set(j.code, "a", j.adminKey);
      keyStore.set(j.code, "k", j.playerKey);
      router.push(`/e/${j.code}/admin`);
    } catch (err) {
      toast.error((err as Error).message || "Couldn't create the event.");
      setBusy(false);
    }
  }

  return (
    <main className="relative flex-1">
      <Snow />
      <div className="relative z-10 max-w-5xl mx-auto px-5 py-8 sm:py-14">
        <header className="flex items-center justify-between">
          <Logo />
          <Link className="btn btn-ghost btn-sm" href="/account">Account</Link>
        </header>

        <section className="mt-10 grid lg:grid-cols-[1.2fr_1fr] gap-8 items-start">
          <div>
            <h1 className="font-display text-4xl sm:text-6xl font-bold leading-[1.05]">
              Secret Santa, <span className="text-gold-400">with a live auction</span> on the TV.
            </h1>
            <p className="mt-4 text-lg muted max-w-xl">
              Everyone brings a mystery gift. Coins are won in party games. Then the TV runs the auction by itself while phones do the bidding.
            </p>
            <div className="mt-8 hidden sm:grid sm:grid-cols-2 gap-3">
              {FEATURES.map(([i, t, d]) => (
                <div key={t} className="card-soft p-4">
                  <div className="text-2xl">{i}</div>
                  <div className="font-bold mt-1">{t}</div>
                  <div className="text-sm muted">{d}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) router.push(`/e/${code.trim().toUpperCase()}`); }} className="card p-5">
              <div className="font-display text-xl font-semibold mb-3">Join a gathering</div>
              <div className="flex gap-2">
                <input className="input uppercase tracking-[0.3em] font-bold text-center text-xl" placeholder="CODE" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Join code" />
                <button className="btn btn-gold" disabled={!code.trim()}>Join</button>
              </div>
            </form>

            <form onSubmit={create} className="card p-5 space-y-3">
              <div className="font-display text-xl font-semibold">Host a gathering</div>
              <Field label="Your name">
                <input className="input" value={host} onChange={(e) => setHost(e.target.value)} placeholder="Your name" maxLength={40} required />
              </Field>
              <Field label="Event name">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Christmas at home" maxLength={60} />
              </Field>
              <button className="btn btn-primary w-full" disabled={busy || !host.trim()}>{busy ? "Creating…" : "Create the event"}</button>
              <p className="text-xs muted">Free and private. You get a host page plus a join code to share.</p>
            </form>

            {mine.length > 0 && (
              <div className="card p-5">
                <div className="font-semibold mb-2">Your events on this device</div>
                <div className="flex flex-wrap gap-2">
                  {mine.map((c) => (
                    <div key={c} className="flex gap-1">
                      <a className="btn btn-ghost btn-sm font-mono" href={`/e/${c}`}>{c}</a>
                      {keyStore.get(c, "a") ? <a className="btn btn-ghost btn-sm" href={`/e/${c}/admin`}>Host</a> : null}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
      {toast.node}
    </main>
  );
}
