"use client";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { startAuction, useEvent, useKeys, useTicker, countdownParts } from "@/lib/client";
import type { EventView, PersonView } from "@/lib/view";
import { Avatar, Coins, Logo, Qr, Snow } from "@/components/ui";
import { lastCall, lotClock, PHASE_LABEL, type ClientPhase } from "@/components/lot";

// ------------------------------------------------------------------ sound + voice

class Sfx {
  ctx: AudioContext | null = null;
  on = true;
  init() {
    if (!this.ctx) this.ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    this.ctx.resume();
  }
  tone(freq: number, dur = 0.15, type: OscillatorType = "sine", gain = 0.15, delay = 0) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  bid() { this.tone(880, 0.12, "triangle"); this.tone(1320, 0.18, "triangle", 0.12, 0.08); }
  tick() { this.tone(440, 0.08, "square", 0.06); }
  gavel() { this.tone(110, 0.25, "square", 0.2); }
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, "triangle", 0.15, i * 0.12)); }
  newLot() { [784, 988, 1175].forEach((f, i) => this.tone(f, 0.2, "sine", 0.12, i * 0.09)); }
}

function say(text: string, enabled: boolean) {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    u.pitch = 1.05;
    const voices = window.speechSynthesis.getVoices();
    const en = voices.find((v) => /en[-_](GB|US)/i.test(v.lang) && /male|daniel|google uk|arthur/i.test(v.name)) || voices.find((v) => v.lang.startsWith("en"));
    if (en) u.voice = en;
    window.speechSynthesis.speak(u);
  } catch {
    /* ignore */
  }
}

// ------------------------------------------------------------------ page

export default function TvPage() {
  const { code: raw } = useParams<{ code: string }>();
  const code = String(raw).toUpperCase();
  const keys = useKeys(code);
  const ev = useEvent(code, { a: keys.a, tv: true, enabled: keys.ready });
  const [started, setStarted] = useState(false);
  const sfx = useRef(new Sfx());

  if (!ev.view) return <main className="flex-1 grid place-items-center text-3xl">{ev.error ?? <span className="shake text-7xl">🎁</span>}</main>;
  const v = ev.view;
  sfx.current.on = v.settings.sounds;

  if (!started)
    return (
      <main className="flex-1 grid place-items-center relative">
        <Snow />
        <button
          className="relative z-10 card p-12 text-center"
          onClick={async () => {
            sfx.current.init();
            say(" ", v.settings.voice);
            setStarted(true);
            try {
              await document.documentElement.requestFullscreen?.();
            } catch {}
            try {
              await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<unknown> } }).wakeLock?.request("screen");
            } catch {}
          }}
        >
          <div className="text-8xl shake">📺</div>
          <div className="font-display text-4xl font-bold mt-4">Start TV mode</div>
          <div className="muted mt-2 text-lg">Click once so the TV can play sounds and the auctioneer voice.</div>
        </button>
      </main>
    );
  return <Tv v={v} serverNow={ev.serverNow} sfx={sfx.current} isHost={!!keys.a} act={ev.act} />;
}

function Tv({ v, serverNow, sfx, isHost, act }: { v: EventView; serverNow: () => number; sfx: Sfx; isHost: boolean; act: ReturnType<typeof useEvent>["act"] }) {
  useTicker(120);
  const a = v.auction;
  const scene: string =
    a.status === "running" || a.status === "paused" ? (v.tvScene === "leaderboard" ? "leaderboard" : "auction") : a.status === "finale" || a.status === "done" ? (v.tvScene === "lobby" ? "lobby" : v.tvScene === "leaderboard" ? "leaderboard" : "done") : v.tvScene;
  return (
    <main className="flex-1 relative overflow-hidden h-dvh">
      <Snow count={24} />
      <div className="relative z-10 h-full flex flex-col p-[2.5vw]">
        <header className="flex items-center justify-between">
          <Logo />
          <div className="font-display text-[2vw] font-bold">{v.name}</div>
          <div className="text-right">
            <div className="muted text-[1vw]">Join at {typeof window !== "undefined" ? window.location.host : ""}</div>
            <div className="font-display text-[2vw] font-bold tracking-[0.2em] text-gold-400">{v.code}</div>
          </div>
        </header>
        <div className="flex-1 min-h-0 mt-[1.5vw]">
          {scene === "auction" && <AuctionScene v={v} now={serverNow()} sfx={sfx} />}
          {scene === "leaderboard" && <Leaderboard v={v} />}
          {scene === "reveal" && <RevealScene v={v} sfx={sfx} />}
          {scene === "done" && <DoneScene v={v} />}
          {(scene === "lobby" || scene === "wishes") && <Lobby v={v} now={serverNow()} />}
        </div>
      </div>
      {isHost && <TvRemote v={v} act={act} />}
    </main>
  );
}

// small floating host controls, visible only when the TV is opened from the host's device
function TvRemote({ v, act }: { v: EventView; act: ReturnType<typeof useEvent>["act"] }) {
  const [open, setOpen] = useState(false);
  const a = v.auction;
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2 opacity-40 hover:opacity-100 transition">
      {open && (
        <div className="card p-3 flex flex-col gap-2 text-sm">
          {a.status === "setup" && <button className="btn btn-gold btn-sm" onClick={() => startAuction(act)}>Start auction</button>}
          {a.status === "running" && <button className="btn btn-ghost btn-sm" onClick={() => act({ type: "pauseAuction", note: "Intermission" })}>Pause</button>}
          {a.status === "paused" && <button className="btn btn-gold btn-sm" onClick={() => act({ type: "resumeAuction" })}>Resume</button>}
          {a.status === "running" && !v.settings.autoAdvance && a.lot?.settledAt && <button className="btn btn-gold btn-sm" onClick={() => act({ type: "nextLot" })}>Next lot</button>}
          {(["lobby", "auction", "leaderboard", "reveal"] as const).map((s) => (
            <button key={s} className={`btn btn-sm ${v.tvScene === s ? "btn-gold" : "btn-ghost"}`} onClick={() => act({ type: "setScene", scene: s })}>{s}</button>
          ))}
          {v.tvScene === "reveal" && <button className="btn btn-primary btn-sm" onClick={() => act({ type: "revealNext" })}>Reveal next</button>}
        </div>
      )}
      <button className="btn btn-ghost" onClick={() => setOpen(!open)}>🎛️</button>
    </div>
  );
}

// ------------------------------------------------------------------ lobby

function Lobby({ v, now }: { v: EventView; now: number }) {
  const url = typeof window !== "undefined" ? `${window.location.origin}/e/${v.code}` : "";
  const party = v.settings.partyDate ? new Date(v.settings.partyDate).getTime() : 0;
  const cd = countdownParts(party - now);
  return (
    <div className="h-full grid grid-cols-[auto_1fr] gap-[3vw] items-center">
      <div className="card p-[2vw] text-center">
        <Qr text={url} size={Math.round(typeof window !== "undefined" ? window.innerWidth * 0.18 : 260)} />
        <div className="mt-[1vw] text-[1.3vw] muted">Scan to join, or type the code</div>
        <div className="font-display text-[4.5vw] font-bold tracking-[0.25em] text-gold-400 leading-none mt-[0.5vw]">{v.code}</div>
      </div>
      <div className="min-w-0">
        <h1 className="font-display text-[4.2vw] font-bold leading-tight">
          {v.auction.status === "setup" ? <>Secret Santa <span className="text-gold-400">Auction</span></> : "Merry Christmas!"}
        </h1>
        {party > now && (
          <div className="font-display text-[2.4vw] mt-[0.5vw] tabular-nums muted">
            Starts in {cd.d > 0 ? `${cd.d}d ` : ""}{cd.h}h {String(cd.m).padStart(2, "0")}m {String(cd.s).padStart(2, "0")}s
          </div>
        )}
        <div className="flex gap-[2vw] mt-[1.5vw] text-[1.5vw]">
          <Stat n={v.people.length} label="guests" />
          <Stat n={v.giftCount} label="gifts in" />
          <Stat n={v.people.filter((p) => p.hasWishlist).length} label="wishlists" />
          {v.settings.drawMode !== "none" && <Stat n={v.people.filter((p) => p.seenDraw).length} label="opened their draw" />}
        </div>
        <div className="flex flex-wrap gap-[1vw] mt-[2vw]">
          {v.people.map((p) => (
            <div key={p.id} className="flex flex-col items-center w-[7vw] slide-up">
              <div className="relative">
                <Avatar p={p} size={Math.round(typeof window !== "undefined" ? window.innerWidth * 0.045 : 60)} />
                {p.hasGift && <span className="absolute -bottom-1 -right-1 text-[1.4vw]">🎁</span>}
              </div>
              <div className={`text-[1.1vw] mt-[0.3vw] truncate max-w-full ${p.joined ? "" : "muted"}`}>{p.name}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="card-soft px-[1.2vw] py-[0.6vw]">
      <span className="font-display font-bold text-gold-300 text-[2.2vw]">{n}</span> <span className="muted">{label}</span>
    </div>
  );
}

// ------------------------------------------------------------------ auction

function AuctionScene({ v, now, sfx }: { v: EventView; now: number; sfx: Sfx }) {
  const a = v.auction;
  const s = v.settings;
  const lot = a.lot;
  const person = (id?: string) => v.people.find((p) => p.id === id);
  const clock = lot ? lotClock(lot, now) : null;
  const phase: ClientPhase | "none" = clock?.phase ?? "none";
  const top = lot?.bids[lot.bids.length - 1];
  const secsLeft = lot && lastCall(lot, now);

  // sound / voice / confetti side effects keyed on changes
  const last = useRef<{ lotId?: string; phase?: string; bidId?: string; paused?: boolean; lastCallLot?: string }>({});
  useEffect(() => {
    const L = last.current;
    if (a.status === "paused" && !L.paused) say(`Let's take a break. ${a.pauseNote ?? ""}`, s.voice);
    L.paused = a.status === "paused";
    if (!lot) return;
    if (L.lotId !== lot.gift.id) {
      sfx.newLot();
      const g = v.groups.find((x) => x.id === lot.gift.forGroupId);
      say(`Lot number ${lot.gift.number}${g ? `, for ${g.label}` : ""}. Bidding is open!`, s.voice);
      L.lotId = lot.gift.id;
      L.phase = phase;
      L.bidId = top?.id;
      return;
    }
    if (top && L.bidId !== top.id) {
      sfx.bid();
      say(`${top.amount}, ${person(top.pid)?.name ?? ""}`, s.voice);
      L.bidId = top.id;
    }
    if (secsLeft && L.lastCallLot !== lot.gift.id) {
      sfx.tick();
      say(`Last ${secsLeft} seconds! The top bid wins.`, s.voice);
      L.lastCallLot = lot.gift.id;
      L.phase = phase; // one announcement at a time
    }
    if (L.phase !== phase) {
      if (phase === "once") { sfx.tick(); say("Going once", s.voice); }
      if (phase === "twice") { sfx.tick(); say("Going twice", s.voice); }
      if (phase === "thrice") { sfx.tick(); say("Going three times", s.voice); }
      if (phase === "sold") {
        sfx.gavel();
        setTimeout(() => sfx.fanfare(), 250);
        say(`Sold, to ${person(top?.pid)?.name ?? "the winner"}, for ${top?.amount ?? 0}! It's ${lot.gift.title ?? "a surprise"}!`, s.voice);
        const end = Date.now() + 1800;
        (function frame() {
          confetti({ particleCount: 7, angle: 60, spread: 70, origin: { x: 0 }, colors: ["#ffd25a", "#e5323b", "#ffffff", "#1a5e43"] });
          confetti({ particleCount: 7, angle: 120, spread: 70, origin: { x: 1 }, colors: ["#ffd25a", "#e5323b", "#ffffff", "#1a5e43"] });
          if (Date.now() < end) requestAnimationFrame(frame);
        })();
      }
      if (phase === "passed") say(`No bids. Santa will place lot ${lot.gift.number} at the end.`, s.voice);
      L.phase = phase;
    }
  });

  if (a.status === "paused")
    return (
      <div className="h-full grid grid-cols-[1fr_1fr] gap-[3vw] items-center">
        <div className="text-center">
          <div className="text-[9vw]">⏸️</div>
          <div className="font-display text-[4.5vw] font-bold">{a.pauseNote || "Intermission"}</div>
          <div className="muted text-[1.8vw]">Win {s.tokenName} now. Bidding comes back soon!</div>
        </div>
        <Leaderboard v={v} compact />
      </div>
    );
  if (!lot || !clock) return <div className="h-full grid place-items-center font-display text-[4vw]">Next lot coming up…</div>;
  const group = v.groups.find((g) => g.id === lot.gift.forGroupId);
  const topP = person(top?.pid);
  const sold = phase === "sold";
  const passed = phase === "passed";
  const ring = Math.min(1, clock.stepFrac);
  return (
    <div className="h-full grid grid-cols-[1.05fr_1fr] gap-[2.5vw]">
      {/* left: the lot */}
      <div className="card p-[2vw] flex flex-col">
        <div className="flex items-center justify-between">
          <div className="text-[1.4vw] muted">Lot {a.done + (lot.settledAt ? 0 : 1)} of {a.total}</div>
          {group && <div className="chip text-[1.4vw]! px-[1vw]! py-[0.3vw]!">{group.emoji} For {group.label}</div>}
        </div>
        <div className="flex-1 grid place-items-center">
          {sold || (passed && false) ? (
            <div className="text-center pop">
              <div className="text-[1.8vw] muted">It&apos;s…</div>
              <div className="font-display text-[4.6vw] font-bold text-gold-300 glow leading-tight">{lot.gift.title}</div>
              {lot.gift.description && <div className="text-[1.6vw] muted mt-[0.5vw]">{lot.gift.description}</div>}
              {lot.gift.broughtBy && (
                <div className="mt-[1.5vw] text-[1.7vw] flex items-center justify-center gap-[0.8vw]">
                  Brought by <Avatar p={person(lot.gift.broughtBy)} size={44} /> <b>{person(lot.gift.broughtBy)?.name}</b>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center">
              <div className={`text-[11vw] leading-none ${phase === "thrice" ? "shake" : ""}`}>🎁</div>
              <div className="font-display text-[8vw] font-bold leading-none mt-[0.5vw]">#{lot.gift.number}</div>
              {lot.gift.wrapping && <div className="text-[1.7vw] muted mt-[0.5vw]">🎀 {lot.gift.wrapping}</div>}
            </div>
          )}
        </div>
        {!sold && lot.gift.hintsTotal > 0 && (
          <div className="grid grid-cols-3 gap-[1vw]">
            {Array.from({ length: lot.gift.hintsTotal }).map((_, i) => (
              <div key={i} className={`card-soft p-[1vw] text-center text-[1.5vw] min-h-[5vw] grid place-items-center ${lot.gift.hints[i] ? "slide-up" : "opacity-40"}`}>
                {lot.gift.hints[i] ? <span>💡 {lot.gift.hints[i]}</span> : <span>🔒 Hint {i + 1}</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* right: bidding */}
      <div className="flex flex-col gap-[1.5vw] min-h-0">
        <div className="card p-[2vw] text-center">
          <div className={`font-display font-bold leading-none ${sold ? "text-[6vw] text-gold-300 glow" : phase === "open" ? "text-[3.6vw]" : "text-[4.6vw] text-berry-500"}`}>{PHASE_LABEL[phase as ClientPhase]}</div>
          {!sold && !passed && (
            <div className="flex justify-center gap-[1vw] mt-[1.2vw]">
              {(["once", "twice", "thrice"] as const).map((p, i) => {
                const idx = ["open", "once", "twice", "thrice", "closing"].indexOf(phase);
                const filled = idx > i + 1 || (idx === i + 1);
                return <div key={p} className={`h-[0.9vw] w-[8vw] rounded-full ${filled ? "bg-berry-500" : "bg-white/10"} overflow-hidden`}>{idx === i ? <div className="h-full bg-gold-400" style={{ width: `${ring * 100}%` }} /> : null}</div>;
              })}
            </div>
          )}
          {secsLeft && <div className="text-[1.8vw] text-gold-300 font-bold tabular-nums mt-[1vw]">Last {secsLeft}s. The top bid wins!</div>}
          {passed && <div className="text-[1.8vw] muted mt-[1vw]">Santa will place this one at the end 🎅</div>}
          {sold && clock.untilNext !== undefined && <div className="text-[1.4vw] muted mt-[1vw]">Next lot in {Math.ceil(clock.untilNext / 1000)}s</div>}
        </div>
        <div className={`card p-[2vw] flex items-center gap-[2vw] ${top ? "" : "justify-center"}`}>
          {top ? (
            <>
              <Avatar p={topP} size={Math.round(typeof window !== "undefined" ? window.innerWidth * 0.08 : 100)} ring={sold} />
              <div className="min-w-0">
                <div className="text-[1.5vw] muted">{sold ? "Winner" : "Top bid"}</div>
                <div className="font-display text-[3.4vw] font-bold truncate leading-tight">{topP?.name}</div>
              </div>
              <div className="ml-auto text-right">
                <div className="font-display text-[6vw] font-bold text-gold-300 leading-none tabular-nums pop" key={top.id}>{top.amount}</div>
                <div className="text-[1.3vw] muted">{s.tokenName}</div>
              </div>
            </>
          ) : (
            <div className="text-center">
              <div className="font-display text-[3vw] font-bold">No bids yet</div>
              <div className="text-[1.6vw] muted">Opening bid {lot.minBid} · {lot.eligibleCount} can bid</div>
            </div>
          )}
        </div>
        <div className="card p-[1.5vw] flex-1 min-h-0 overflow-hidden">
          <div className="text-[1.2vw] muted mb-[0.5vw]">Bids</div>
          <ul className="space-y-[0.4vw]">
            {lot.bids.slice().reverse().slice(0, 6).map((b, i) => (
              <li key={b.id} className={`flex items-center gap-[0.8vw] text-[1.6vw] ${i === 0 ? "font-bold" : "opacity-60"} slide-up`}>
                <Avatar p={person(b.pid)} size={30} />
                <span className="flex-1 truncate">{person(b.pid)?.name}</span>
                <span className="tabular-nums text-gold-300">{b.amount}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ leaderboard

function Leaderboard({ v, compact }: { v: EventView; compact?: boolean }) {
  const ranked = v.people.slice().sort((a, b) => b.tokens - a.tokens);
  return (
    <div className={`h-full flex flex-col ${compact ? "" : "max-w-[70vw] mx-auto w-full"}`}>
      <div className="font-display text-[3vw] font-bold mb-[1vw]">🏆 {v.settings.tokenName} leaderboard</div>
      <div className={`grid ${ranked.length > 10 && !compact ? "grid-cols-2" : "grid-cols-1"} gap-[0.8vw] content-start`}>
        {ranked.slice(0, compact ? 8 : 20).map((p: PersonView, i) => (
          <div key={p.id} className="card-soft flex items-center gap-[1vw] px-[1.2vw] py-[0.6vw] text-[1.7vw] slide-up">
            <span className="w-[2.5vw] font-display font-bold text-gold-400">{i + 1}</span>
            <Avatar p={p} size={36} />
            <span className="flex-1 truncate">{p.name}</span>
            {p.wonGiftNumber ? <span className="chip">🎁 #{p.wonGiftNumber}</span> : null}
            <Coins n={p.tokens} />
          </div>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ reveal show

function RevealScene({ v, sfx }: { v: EventView; sfx: Sfx }) {
  const r = v.reveal;
  const last = useRef(-2);
  const person = (id?: string) => v.people.find((p) => p.id === id);
  const cur = r && r.index >= 0 ? r.pairs[r.index] : undefined;
  useEffect(() => {
    if (!r || r.index === last.current) return;
    last.current = r.index;
    if (cur) {
      sfx.fanfare();
      say(`${person(cur.recipient)?.name}, your Secret Santa was, ${person(cur.giver)?.name}!`, v.settings.voice);
      confetti({ particleCount: 120, spread: 90, origin: { y: 0.6 } });
    }
  });
  if (!r) return <div className="h-full grid place-items-center text-[3vw] font-display">The reveal show works with a classic (person) draw.</div>;
  if (!cur) return <div className="h-full grid place-items-center text-center"><div><div className="text-[10vw]">🎅</div><div className="font-display text-[5vw] font-bold">Who was your Secret Santa?</div></div></div>;
  return (
    <div className="h-full grid place-items-center text-center" key={r.index}>
      <div>
        <div className="flex items-center justify-center gap-[2vw] pop">
          <Avatar p={person(cur.recipient)} size={150} />
          <div className="font-display text-[4vw] font-bold">{person(cur.recipient)?.name}</div>
        </div>
        <div className="text-[2.4vw] muted mt-[1.5vw]">your Secret Santa was…</div>
        <div className="flex items-center justify-center gap-[2vw] mt-[1.5vw] pop" style={{ animationDelay: "1.2s" }}>
          <Avatar p={person(cur.giver)} size={150} ring />
          <div className="font-display text-[5vw] font-bold text-gold-300 glow">{person(cur.giver)?.name}</div>
        </div>
        <div className="muted mt-[2vw] text-[1.3vw]">{r.index + 1} of {Object.keys(r.pairs).length >= 0 ? v.people.length : 0}</div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ done

function DoneScene({ v }: { v: EventView }) {
  const person = (id?: string) => v.people.find((p) => p.id === id);
  const sold = v.auction.sold;
  return (
    <div className="h-full flex flex-col">
      <div className="font-display text-[3.4vw] font-bold">🎄 Everyone&apos;s gifts</div>
      <div className="grid grid-cols-3 gap-[1vw] mt-[1vw] content-start overflow-hidden">
        {sold.map((g) => (
          <div key={g.id} className="card-soft p-[1vw] flex items-center gap-[1vw] slide-up">
            <Avatar p={person(g.winnerId)} size={48} />
            <div className="min-w-0">
              <div className="font-bold text-[1.5vw] truncate">{person(g.winnerId)?.name}</div>
              <div className="text-[1.2vw] truncate"><span className="text-gold-300">#{g.number}</span> {g.title}</div>
              <div className="text-[1vw] muted truncate">from {person(g.broughtBy)?.name}{g.price ? ` · ${g.price}` : " · Santa's choice"}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
