"use client";
import { useState } from "react";
import { IDEAS, IDEAS_CHECKED, OFFERS, type IdeaFor } from "@/lib/ideas";

const FILTERS: [IdeaFor, string][] = [
  ["guy", "🧔 For a guy"],
  ["girl", "👩 For a girl"],
];

/** Gift ideas. Opens on the side this guest drew; `drew` is the name of that group, if any. */
export function IdeasTab({ drew }: { drew?: string }) {
  const [side, setSide] = useState<IdeaFor>(/girl|wom/i.test(drew ?? "") ? "girl" : "guy");
  const items = IDEAS.filter((i) => i.for === side || i.for === "anyone").sort((a, b) => a.price - b.price);
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h2 className="font-display text-lg font-semibold">Gift ideas in Egypt</h2>
        <p className="text-sm muted mt-1">Prices were checked on {IDEAS_CHECKED} and can change. Delivery is extra. <b className="text-snow">Order early</b> and ask the shop to confirm it arrives before the party.</p>
        <div className="grid grid-cols-2 gap-2 mt-4">
          {FILTERS.map(([id, label]) => (
            <button key={id} onClick={() => setSide(id)} aria-pressed={side === id} className={`btn ${side === id ? "btn-gold" : "btn-ghost"}`}>{label}</button>
          ))}
        </div>
      </div>
      <ul className="space-y-2">
        {items.map((i) => (
          <li key={i.url} className="card-soft p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold">{i.title}</div>
                <div className="text-sm muted">{i.shop.name} · {i.shop.delivery}</div>
              </div>
              <div className="text-right whitespace-nowrap">
                <div className="font-bold text-gold-300">{i.price} EGP</div>
                {i.was && <div className="text-xs muted"><s>{i.was}</s> on offer</div>}
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <a className="btn btn-gold btn-sm flex-1" href={i.url} target="_blank" rel="noopener noreferrer nofollow">See it</a>
              <a className="btn btn-ghost btn-sm flex-1" href={i.shop.instagram} target="_blank" rel="noopener noreferrer nofollow">Instagram</a>
            </div>
          </li>
        ))}
      </ul>
      <div className="card p-5">
        <h2 className="font-display text-lg font-semibold">Offers on Instagram</h2>
        <ul className="mt-2 divide-y divide-white/5">
          {OFFERS.map((s) => (
            <li key={s.url}>
              <a className="block py-3" href={s.url} target="_blank" rel="noopener noreferrer nofollow">
                <span className="font-semibold underline decoration-gold-400/60">{s.name}</span>
                <span className="block text-sm muted">{s.note}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
