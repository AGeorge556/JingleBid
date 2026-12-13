"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useEvent, useKeys, useTicker, countdownParts, fmtTime } from "@/lib/client";
import type { EventView, MeView, PersonView, WishView } from "@/lib/view";
import { Avatar, Coins, Empty, Field, Logo, Modal, Snow, useToast } from "@/components/ui";
import { lastCall, lotClock, tradeSecsLeft, PHASE_LABEL } from "@/components/lot";
import { IdeasTab } from "@/components/ideas";

type Act = ReturnType<typeof useEvent>["act"];
type Tab = "home" | "auction" | "ideas" | "wish" | "gift" | "mail";

export default function PlayerPage() {
  const { code: raw } = useParams<{ code: string }>();
  const code = String(raw).toUpperCase();
  const keys = useKeys(code);
  const ev = useEvent(code, { k: keys.k, enabled: keys.ready });
  const toast = useToast();

  if (!keys.ready || (!ev.view && !ev.error)) return <Loading />;
  if (ev.status === 401 && keys.k) {
    return <Center><p className="mb-4">{ev.error}</p><button className="btn btn-gold" onClick={() => keys.update("k", null)}>Join again</button></Center>;
  }
  if (!ev.view && !ev.error) return <Center><div className="text-6xl shake">🎁</div></Center>;
  if (!ev.view) return <Center><div className="text-5xl mb-3">🔍</div><p>{ev.error}</p><Link href="/" className="btn btn-ghost mt-4">Back</Link></Center>;
  const v = ev.view;
  if (!v.me) return <JoinScreen v={v} act={ev.act} onJoined={(k) => keys.update("k", k)} toast={toast} />;
  return <PlayerApp v={v} me={v.me} act={ev.act} serverNow={ev.serverNow} toast={toast} isHost={!!keys.a} conn={ev.error} />;
}

function Loading() {
  return <Center><div className="text-5xl shake">🎁</div></Center>;
}
function Center({ children }: { children: React.ReactNode }) {
  return <main className="flex-1 grid place-items-center p-6 text-center"><div>{children}</div></main>;
}

// ------------------------------------------------------------------ join

function JoinScreen({ v, act, onJoined, toast }: { v: EventView; act: Act; onJoined: (k: string) => void; toast: ReturnType<typeof useToast> }) {
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [groupId, setGroupId] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const unclaimed = v.people.filter((p) => !p.joined);
  const existing = v.people.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const needsGroup = v.settings.drawMode !== "person" && v.groups.length > 0 && !existing?.groupId;

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await act({ type: "join", name, pin, groupId: groupId || undefined });
    setBusy(false);
    if (!r.ok) return toast.error(r.error!);
    onJoined(String(r.result!.key));
  }
  return (
    <main className="relative flex-1">
      <Snow count={18} />
      <div className="relative z-10 max-w-md mx-auto px-5 py-10">
        <Logo small />
        <h1 className="font-display text-3xl font-bold mt-6">{v.name}</h1>
        <p className="muted">Type your name, pick a PIN, and you&apos;re in the draw.</p>
        <form onSubmit={join} className="card p-5 mt-6 space-y-4">
          {unclaimed.length > 0 && (
            <div>
              <span className="label">Are you one of these?</span>
              <div className="flex flex-wrap gap-2">
                {unclaimed.map((p) => (
                  <button type="button" key={p.id} onClick={() => setName(p.name)} className={`chip ${name === p.name ? "bg-gold-400! text-pine-950" : ""}`}>{p.emoji} {p.name}</button>
                ))}
              </div>
            </div>
          )}
          <Field label="Your name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoFocus />
          </Field>
          <Field label="PIN (4 digits)" hint={existing?.hasPin ? "Type your PIN to sign in." : "Pick one you'll remember. You need it to open the app again on another phone or browser."}>
            <input className="input tracking-[0.5em] text-center font-bold" inputMode="numeric" pattern="\d{4,8}" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} required />
          </Field>
          {needsGroup && (
            <div>
              <span className="label">Which group are you in?</span>
              <div className="grid grid-cols-2 gap-2">
                {v.groups.map((g) => (
                  <button type="button" key={g.id} onClick={() => setGroupId(g.id)} className={`btn ${groupId === g.id ? "btn-gold" : "btn-ghost"}`}>{g.emoji} {g.name}</button>
                ))}
              </div>
            </div>
          )}
          <button className="btn btn-primary w-full text-lg" disabled={busy || !name.trim() || (needsGroup && !groupId && !existing)}>{busy ? "Joining…" : existing?.joined ? "Sign in" : "Join the fun"}</button>
        </form>
        <p className="text-center text-sm muted mt-6">{v.people.length} {v.people.length === 1 ? "person" : "people"} in this gathering</p>
      </div>
      {toast.node}
    </main>
  );
}

// ------------------------------------------------------------------ app shell

function PlayerApp({ v, me, act, serverNow, toast, isHost, conn }: { v: EventView; me: MeView; act: Act; serverNow: () => number; toast: ReturnType<typeof useToast>; isHost: boolean; conn: string | null }) {
  const [tab, setTab] = useState<Tab>("home");
  const prevStatus = useRef(v.auction.status);
  useEffect(() => {
    if (prevStatus.current !== "running" && v.auction.status === "running") setTab("auction");
    prevStatus.current = v.auction.status;
  }, [v.auction.status]);
  const run = async (a: Parameters<Act>[0], okMsg?: string) => {
    const r = await act(a);
    if (!r.ok) toast.error(r.error!);
    else if (okMsg) toast.ok(okMsg);
    return r.ok;
  };
  const mailOn = v.settings.drawMode === "person" && v.drawDone;
  const tabs: [Tab, string, string][] = [
    ["home", "🏠", "Home"],
    ["auction", "🔨", "Auction"],
    ["ideas", "💡", "Ideas"],
    ["wish", "📝", "Wishes"],
    ["gift", "🎁", "My gift"],
    ...(mailOn ? ([["mail", "✉️", "Mail"]] as [Tab, string, string][]) : []),
  ];
  const live = v.auction.status === "running";
  const takeable = live && !me.won ? v.auction.lot?.trade?.offers.find((o) => !me.trade?.blocks[o.gift.id]) : undefined;
  return (
    <main className="flex-1 flex flex-col">
      <header className="sticky top-0 z-20 bg-pine-950/85 backdrop-blur border-b border-white/5">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center gap-3">
          <Avatar p={me} size={36} />
          <div className="min-w-0 flex-1">
            <div className="font-bold truncate">{me.name}</div>
            <div className="text-xs muted truncate">{v.name}</div>
          </div>
          <Coins n={me.tokens} />
          {isHost && <a href={`/e/${v.code}/admin`} className="btn btn-ghost btn-sm">Host</a>}
        </div>
        {conn && <div className="text-center text-xs bg-berry-600/80 py-1">{conn}</div>}
      </header>
      <div className="flex-1 max-w-xl w-full mx-auto px-4 pt-4 pb-28">
        {tab === "home" && <HomeTab v={v} me={me} run={run} go={setTab} serverNow={serverNow} />}
        {tab === "auction" && <AuctionTab v={v} me={me} run={run} serverNow={serverNow} />}
        {tab === "ideas" && <IdeasTab drew={me.drew?.kind === "group" ? me.drew.group.name : undefined} />}
        {tab === "wish" && <WishTab v={v} me={me} run={run} />}
        {tab === "gift" && <GiftTab v={v} me={me} run={run} />}
        {tab === "mail" && <MailTab v={v} me={me} run={run} />}
      </div>
      {takeable && tab !== "auction" && (
        <button className="btn btn-gold fixed bottom-20 inset-x-4 z-30 max-w-xl mx-auto" onClick={() => setTab("auction")}>Lot #{takeable.gift.number} is up for trade. Take a look!</button>
      )}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-pine-950/95 backdrop-blur border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-xl mx-auto grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
          {tabs.map(([id, icon, label]) => (
            <button key={id} onClick={() => setTab(id)} className={`py-2.5 flex flex-col items-center text-xs font-semibold relative ${tab === id ? "text-gold-400" : "text-white/60"}`}>
              <span className="text-xl">{icon}</span>
              {label}
              {id === "auction" && live && <span className="absolute top-1.5 right-1/4 w-2.5 h-2.5 rounded-full bg-berry-500 pulse-ring" />}
            </button>
          ))}
        </div>
      </nav>
      {toast.node}
    </main>
  );
}

type Run = (a: { type: string; [k: string]: unknown }, okMsg?: string) => Promise<boolean>;

// ------------------------------------------------------------------ home

function HomeTab({ v, me, run, go, serverNow }: { v: EventView; me: MeView; run: Run; go: (t: Tab) => void; serverNow: () => number }) {
  useTicker(1000);
  const s = v.settings;
  const [editProfile, setEditProfile] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const party = s.partyDate ? new Date(s.partyDate).getTime() : 0;
  const left = party ? party - serverNow() : 0;
  const cd = countdownParts(left);
  const steps = [
    { done: me.wishlist.length > 0, text: "Add a few wishes to your list", tab: "wish" as Tab },
    { done: me.gifts.length > 0, text: `Register the gift you're bringing (budget ${s.budget} ${s.currency})`, tab: "gift" as Tab },
    ...(s.drawMode !== "none" ? [{ done: me.seenDraw, text: v.drawDone ? "Open your Secret Santa draw" : "Wait for the draw to open", tab: "home" as Tab }] : []),
    { done: me.hasPin, text: "Set a PIN to sign in on other devices", tab: "pin" as unknown as Tab },
  ];
  const group = v.groups.find((g) => g.id === me.groupId);
  return (
    <div className="space-y-4">
      {me.won && (
        <div className="card p-5 text-center pop border-gold-400/40">
          <div className="text-sm muted">You won</div>
          <div className="font-display text-3xl font-bold text-gold-300 mt-1">Lot #{me.won.number}</div>
          {me.won.broughtBy && <p className="mt-2 text-sm">Brought by {v.people.find((p) => p.id === me.won!.broughtBy)?.name}</p>}
        </div>
      )}
      {party > 0 && left > 0 && (
        <div className="card p-5 text-center">
          <div className="text-sm muted">The gathering starts in</div>
          <div className="font-display text-4xl font-bold mt-1 tabular-nums">
            {cd.d > 0 && <>{cd.d}<span className="text-lg muted">d </span></>}
            {cd.h}<span className="text-lg muted">h </span>{cd.m}<span className="text-lg muted">m </span>{cd.s}<span className="text-lg muted">s</span>
          </div>
          <div className="text-sm muted mt-1">{new Date(party).toLocaleString([], { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>
        </div>
      )}

      {s.drawMode !== "none" && <DrawCard v={v} me={me} run={run} go={go} />}

      <div className="card p-5">
        <div className="font-display text-lg font-semibold mb-3">Before the party</div>
        <ul className="space-y-2">
          {steps.map((st) => (
            <li key={st.text}>
              <button onClick={() => (String(st.tab) === "pin" ? setPinOpen(true) : go(st.tab))} className="flex items-center gap-3 w-full text-left">
                <span className={`w-6 h-6 rounded-full grid place-items-center text-sm ${st.done ? "bg-pine-600" : "border-2 border-white/25"}`}>{st.done ? "✓" : ""}</span>
                <span className={st.done ? "muted line-through" : ""}>{st.text}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display text-lg font-semibold">About you</div>
            <div className="text-sm muted">Helps your Santa pick well{group ? ` · ${group.emoji} ${group.name}` : ""}</div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setEditProfile(true)}>Edit</button>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          {(["likes", "dislikes", "sizes", "colors", "allergies"] as const).map((k) => (
            <div key={k} className="card-soft p-2.5">
              <dt className="muted text-xs capitalize">{k}</dt>
              <dd>{me.profile[k] || "—"}</dd>
            </div>
          ))}
        </dl>
      </div>

      <TokensCard v={v} me={me} />
      <Feed v={v} />

      <ProfileModal open={editProfile} onClose={() => setEditProfile(false)} v={v} me={me} run={run} />
      <PinModal open={pinOpen} onClose={() => setPinOpen(false)} run={run} />
    </div>
  );
}

function DrawCard({ v, me, run, go }: { v: EventView; me: MeView; run: Run; go: (t: Tab) => void }) {
  const [opening, setOpening] = useState(false);
  if (!v.drawDone)
    return (
      <div className="card p-5 flex items-center gap-4">
        <div className="text-4xl">🎲</div>
        <div>
          <div className="font-display text-lg font-semibold">The draw isn&apos;t open yet</div>
          <div className="text-sm muted">You&apos;re on the list. You&apos;ll see {v.settings.drawMode === "group" ? "which group you're shopping for" : "who you're shopping for"} right here.</div>
        </div>
      </div>
    );
  const drawsOwnLabel = !me.drew && v.settings.drawMode === "group";
  if (!me.drew && !drawsOwnLabel) return null;
  if (drawsOwnLabel && !me.groupId)
    return <div className="card p-5">Pick your group under <b>About you</b> below, then you can draw.</div>;
  if (!me.drew || !me.seenDraw)
    return (
      <button
        className="card p-6 w-full text-center"
        disabled={opening}
        onClick={() => {
          setOpening(true);
          setTimeout(async () => {
            await run({ type: drawsOwnLabel ? "drawLabel" : "seeDraw" });
            setOpening(false);
          }, 900);
        }}
      >
        <div className={`text-7xl inline-block ${opening ? "pop" : "shake"}`}>{opening ? "✨" : "🎁"}</div>
        <div className="font-display text-xl font-bold mt-3">{drawsOwnLabel ? "Draw now: who are you buying for?" : "Your draw is ready"}</div>
        <div className="muted text-sm">Tap to unwrap it. Make sure nobody is looking!</div>
      </button>
    );
  const d = me.drew;
  return (
    <div className="card p-5 pop">
      <div className="text-sm muted">You&apos;re the Secret Santa for</div>
      {d.kind === "group" ? (
        <>
          <div className="font-display text-4xl font-bold text-gold-300 mt-1">{d.group.emoji} {d.group.label}</div>
          <p className="text-sm muted mt-2">
            Buy one gift for {d.group.label}, up to {v.settings.budget} {v.settings.currency}. It goes into the auction, and only {d.group.name.toLowerCase()} can bid on it.
          </p>
          <button className="btn btn-gold w-full mt-4" onClick={() => go("ideas")}>Show me gift ideas</button>
          <button className="btn btn-ghost w-full mt-2" onClick={() => go("gift")}>I bought it: register my gift</button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3 mt-2">
            <Avatar p={d.person} size={56} />
            <div className="font-display text-3xl font-bold text-gold-300">{d.person.name}</div>
          </div>
          <div className="grid grid-cols-2 gap-2 mt-4 text-sm">
            {(["likes", "dislikes", "sizes", "colors", "allergies"] as const).filter((k) => d.profile[k]).map((k) => (
              <div key={k} className="card-soft p-2.5"><div className="muted text-xs capitalize">{k}</div>{d.profile[k]}</div>
            ))}
          </div>
          <div className="mt-4">
            <div className="label">Their wishlist</div>
            {d.wishlist.length ? <WishItems items={d.wishlist} ownerId={d.person.id} run={run} /> : <p className="text-sm muted">No wishes yet. Send them anonymous Santa mail to ask!</p>}
          </div>
          <div className="flex gap-2 mt-4">
            <button className="btn btn-ghost flex-1" onClick={() => go("mail")}>✉️ Santa mail</button>
            <button className="btn btn-gold flex-1" onClick={() => go("gift")}>🎁 My gift</button>
          </div>
        </>
      )}
    </div>
  );
}

function TokensCard({ v, me }: { v: EventView; me: MeView }) {
  const s = v.settings;
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <div className="font-display text-lg font-semibold">Your {s.tokenName}</div>
        <Coins n={me.tokens} big />
      </div>
      <p className="text-sm muted mt-1">
        {s.tokenMode === "fixed" && `Everyone starts with ${s.startTokens}. Spend them in the auction.`}
        {s.tokenMode === "earned" && "Win them in the party games, then spend them in the auction."}
        {s.tokenMode === "both" && `Everyone starts with ${s.startTokens}, and you can win more in the party games.`}
      </p>
      {me.ledger.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {me.ledger.slice().reverse().slice(0, 8).map((e) => (
            <li key={e.id} className="flex justify-between gap-3">
              <span className="truncate">{e.reason}</span>
              <span className={e.amount >= 0 ? "text-green-300 font-bold" : "text-berry-500 font-bold"}>{e.amount >= 0 ? "+" : ""}{e.amount}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Feed({ v }: { v: EventView }) {
  if (!v.feed.length) return null;
  return (
    <div className="card p-5">
      <div className="font-display text-lg font-semibold mb-2">What&apos;s happening</div>
      <ul className="space-y-2 text-sm">
        {v.feed.slice().reverse().slice(0, 12).map((f) => (
          <li key={f.id} className="flex gap-2"><span>{f.emoji}</span><span className="flex-1">{f.text}</span><span className="muted text-xs whitespace-nowrap">{fmtTime(f.at)}</span></li>
        ))}
      </ul>
    </div>
  );
}

function ProfileModal({ open, onClose, v, me, run }: { open: boolean; onClose: () => void; v: EventView; me: MeView; run: Run }) {
  const [p, setP] = useState(me.profile);
  const [groupId, setGroupId] = useState(me.groupId ?? "");
  useEffect(() => { if (open) { setP(me.profile); setGroupId(me.groupId ?? ""); } }, [open, me.profile, me.groupId]);
  const set = (k: keyof typeof p) => (e: React.ChangeEvent<HTMLInputElement>) => setP({ ...p, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title="About you">
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "setProfile", profile: p, groupId: me.drew ? undefined : groupId }, "Saved")) onClose(); }}>
        <Field label="I love…"><input className="input" value={p.likes ?? ""} onChange={set("likes")} placeholder="coffee, football, books" /></Field>
        <Field label="Please no…"><input className="input" value={p.dislikes ?? ""} onChange={set("dislikes")} placeholder="perfume, scary movies" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sizes"><input className="input" value={p.sizes ?? ""} onChange={set("sizes")} placeholder="M, shoe 42" /></Field>
          <Field label="Favorite colors"><input className="input" value={p.colors ?? ""} onChange={set("colors")} /></Field>
        </div>
        <Field label="Allergies"><input className="input" value={p.allergies ?? ""} onChange={set("allergies")} placeholder="nuts" /></Field>
        {!me.drew && v.groups.length > 0 && v.settings.drawMode !== "person" && (
          <div>
            <span className="label">My group</span>
            <div className="flex flex-wrap gap-2">
              {v.groups.map((g) => <button type="button" key={g.id} onClick={() => setGroupId(g.id)} className={`btn btn-sm ${groupId === g.id ? "btn-gold" : "btn-ghost"}`}>{g.emoji} {g.name}</button>)}
            </div>
          </div>
        )}
        <button className="btn btn-primary w-full">Save</button>
      </form>
    </Modal>
  );
}

function PinModal({ open, onClose, run }: { open: boolean; onClose: () => void; run: Run }) {
  const [pin, setPin] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Set your PIN">
      <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "setPin", pin }, "PIN saved")) { setPin(""); onClose(); } }}>
        <p className="text-sm muted">With your name and this PIN you can sign in from any phone or laptop.</p>
        <input className="input text-center tracking-[0.5em] text-2xl font-bold" inputMode="numeric" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} autoFocus />
        <button className="btn btn-primary w-full" disabled={pin.length < 4}>Save PIN</button>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ auction (phone)

function AuctionTab({ v, me, run, serverNow }: { v: EventView; me: MeView; run: Run; serverNow: () => number }) {
  useTicker(150);
  const a = v.auction;
  const s = v.settings;
  const [custom, setCustom] = useState("");
  const [sending, setSending] = useState(false);
  const pname = (id?: string) => v.people.find((p) => p.id === id)?.name ?? "?";
  if (a.status === "setup")
    return (
      <div className="space-y-4">
        <Empty icon="🔨" title="The auction starts at the party">
          {a.total} {a.total === 1 ? "gift is" : "gifts are"} registered so far. When the host starts it, this screen turns into your bidding paddle.
        </Empty>
        <TokensCard v={v} me={me} />
      </div>
    );
  if (a.status === "finale" || a.status === "done")
    return (
      <div className="space-y-4">
        <div className="card p-6 text-center">
          <div className="text-6xl">🎄</div>
          <div className="font-display text-2xl font-bold mt-2">The auction is over</div>
          {me.won ? <p className="mt-2">You&apos;re taking home <b className="text-gold-300">lot #{me.won.number}</b></p> : <p className="muted mt-2">Hang on, Santa is placing the last gifts.</p>}
        </div>
        <SoldList v={v} />
      </div>
    );
  if (a.status === "paused")
    return (
      <div className="space-y-4">
        <div className="card p-6 text-center">
          <div className="text-6xl">⏸️</div>
          <div className="font-display text-2xl font-bold mt-2">{a.pauseNote || "Intermission"}</div>
          <p className="muted mt-1">Bidding is paused. Win some {s.tokenName} while you wait!</p>
          <div className="mt-3"><Coins n={me.tokens} big /></div>
        </div>
        <SoldList v={v} />
      </div>
    );
  const lot = a.lot;
  if (!lot) return <Empty icon="⏳" title="Next lot coming up…" />;
  const now = serverNow();
  const c = lotClock(lot, now);
  const secsLeft = lastCall(lot, now);
  const tradeLeft = tradeSecsLeft(lot, now);
  const top = lot.bids[lot.bids.length - 1];
  const iAmTop = top?.pid === me.id;
  const group = v.groups.find((g) => g.id === lot.gift.forGroupId);
  const steps = [lot.minBid, lot.minBid + s.minIncrement * 2, lot.minBid + s.minIncrement * 5].filter((x, i, arr) => arr.indexOf(x) === i);
  const closed = c.phase === "sold" || c.phase === "passed" || c.phase === "closing";
  async function bid(amount: number) {
    if (sending) return;
    setSending(true);
    const ok = await run({ type: "bid", amount });
    setSending(false);
    if (ok) {
      setCustom("");
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(40);
    }
  }
  return (
    <div className="space-y-4">
      <div className="text-center text-sm muted">Lot {a.done + (lot.settledAt ? 0 : 1)} of {a.total}</div>
      {tradeLeft && <TradeCard key={lot.gift.id} v={v} me={me} run={run} secsLeft={tradeLeft} />}
      <div className={`card p-5 text-center ${iAmTop ? "border-gold-400/70" : ""}`}>
        <div className="flex items-center justify-center gap-2">
          <span className="font-display text-5xl font-bold">#{lot.gift.number}</span>
          {group && <span className="chip">{group.emoji} for {group.label}</span>}
        </div>
        {lot.gift.wrapping && <div className="muted mt-1">🎀 {lot.gift.wrapping}</div>}
        {lot.gift.hints.length > 0 && !lot.settledAt && (
          <ul className="mt-3 space-y-1">
            {lot.gift.hints.map((h, i) => <li key={i} className="slide-up">💡 {h}</li>)}
            {lot.gift.hintsTotal > lot.gift.hints.length && <li className="muted text-sm">Another hint is on its way…</li>}
          </ul>
        )}
        <div className="mt-4">
          <div className={`font-display text-2xl font-bold ${c.phase === "sold" ? "text-gold-300 glow" : c.phase === "open" ? "" : "text-berry-500"}`}>{PHASE_LABEL[c.phase]}</div>
          {secsLeft && <div className="text-gold-300 font-bold tabular-nums">Last {secsLeft}s. The top bid wins!</div>}
          {!closed && (
            <div className="h-2 bg-white/10 rounded-full mt-2 overflow-hidden">
              <div className="h-full bg-gold-400 transition-[width] duration-150" style={{ width: `${Math.min(100, c.stepFrac * 100)}%` }} />
            </div>
          )}
        </div>
        <div className="mt-4">
          {top ? (
            <>
              <div className="text-sm muted">{lot.outcome === "sold" ? "Winning bid" : "Top bid"}</div>
              <div className="font-display text-5xl font-bold text-gold-300 tabular-nums">{top.amount}</div>
              <div className={`font-semibold ${iAmTop ? "text-gold-300" : ""}`}>{iAmTop ? "That's you! 🎉" : pname(top.pid)}</div>
            </>
          ) : (
            <div className="muted">No bids yet. Opening bid {lot.minBid}.</div>
          )}
        </div>
      </div>

      {!closed && (
        <div className="card p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm muted">You have</span>
            <Coins n={me.tokens} name={s.tokenName} />
          </div>
          {me.canBid ? (
            iAmTop ? (
              <div className="text-center font-semibold text-gold-300 py-3">You&apos;re winning. Hold tight!</div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {steps.map((amt) => (
                    <button key={amt} className="btn btn-gold text-xl py-4" disabled={sending || amt > me.tokens} onClick={() => bid(amt)}>{amt}</button>
                  ))}
                </div>
                <form className="flex gap-2 mt-2" onSubmit={(e) => { e.preventDefault(); bid(Number(custom)); }}>
                  <input className="input text-center font-bold" inputMode="numeric" placeholder={`${lot.minBid} or more`} value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))} />
                  <button className="btn btn-primary" disabled={sending || !custom}>Bid</button>
                  <button type="button" className="btn btn-ghost" disabled={sending || me.tokens < lot.minBid} onClick={() => bid(me.tokens)}>All in</button>
                </form>
                {me.tokens < lot.minBid && <p className="text-sm text-berry-500 mt-2">Not enough {s.tokenName} for this one.</p>}
              </>
            )
          ) : (
            <p className="text-center muted py-2">{me.bidBlock ?? "You can't bid on this lot."}</p>
          )}
        </div>
      )}

      {lot.bids.length > 0 && (
        <div className="card p-4">
          <div className="label">Bids</div>
          <ul className="space-y-1">
            {lot.bids.slice().reverse().slice(0, 8).map((b, i) => (
              <li key={b.id} className={`flex justify-between ${i === 0 ? "font-bold" : "muted"}`}><span>{pname(b.pid)}</span><span className="tabular-nums">{b.amount}</span></li>
            ))}
          </ul>
        </div>
      )}
      <SoldList v={v} />
    </div>
  );
}

function TradeCard({ v, me, run, secsLeft }: { v: EventView; me: MeView; run: Run; secsLeft: number }) {
  const [keeping, setKeeping] = useState(false);
  const [sending, setSending] = useState(false);
  const coins = v.settings.tokenName;
  const offers = v.auction.lot?.trade?.offers ?? [];
  const send = async (action: Parameters<Run>[0], okMsg?: string) => {
    setSending(true);
    await run(action, okMsg);
    setSending(false);
  };
  return (
    <div className="card p-5 border-gold-400/70">
      <div className="flex items-center justify-between gap-3">
        <div className="font-display text-xl font-bold">Trade window</div>
        <div className="font-display text-2xl font-bold text-gold-300 tabular-nums">{secsLeft}s</div>
      </div>
      {me.won ? (
        me.trade?.offered ? (
          <>
            <p className="mt-2">Lot #{me.won.number} is up for trade. If someone takes it, you get {me.won.price} {coins} back and can bid again.</p>
            <button className="btn btn-ghost w-full mt-3" disabled={sending} onClick={() => send({ type: "offerGift", on: false }, "It's still yours")}>Keep it after all</button>
          </>
        ) : !me.trade?.canOffer ? (
          <p className="muted mt-2">Your gift can&apos;t be traded now: too few lots are left, or nobody can take it.</p>
        ) : keeping ? (
          <p className="muted mt-2">You&apos;re keeping lot #{me.won.number}.</p>
        ) : (
          <>
            <p className="mt-2">You have lot #{me.won.number}. Happy with it?</p>
            <div className="grid grid-cols-2 gap-2 mt-3">
              <button className="btn btn-ghost" disabled={sending} onClick={() => setKeeping(true)}>Keep it</button>
              <button className="btn btn-gold" disabled={sending} onClick={() => send({ type: "offerGift", on: true }, "It's up for trade")}>Trade it</button>
            </div>
          </>
        )
      ) : (
        <>
          {!offers.length && <p className="muted mt-2">If a winner doesn&apos;t want their gift, it shows up here. The first to tap takes it.</p>}
          <ul className="space-y-2 mt-2">
            {offers.map(({ gift, ownerId }) => {
              const block = me.trade?.blocks[gift.id];
              return (
                <li key={gift.id} className="card-soft p-3 flex items-center gap-3">
                  <span className="font-display text-2xl font-bold">#{gift.number}</span>
                  <div className="flex-1 min-w-0 text-sm">
                    <div className="truncate">from {v.people.find((p) => p.id === ownerId)?.name}</div>
                    {block && <div className="muted">{block}</div>}
                  </div>
                  {!block && <button className="btn btn-gold" disabled={sending} onClick={() => send({ type: "takeGift", giftId: gift.id }, `Lot #${gift.number} is yours!`)}>Take it for {gift.price}</button>}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function SoldList({ v }: { v: EventView }) {
  const sold = v.auction.sold;
  if (!sold.length) return null;
  const pname = (id?: string) => v.people.find((p) => p.id === id)?.name ?? "?";
  return (
    <div className="card p-4">
      <div className="label">Gifts handed out</div>
      <ul className="space-y-2">
        {sold.slice().reverse().map((g) => (
          <li key={g.id} className="flex items-center gap-3 text-sm">
            <span className="font-display font-bold text-lg w-10">#{g.number}</span>
            <span className="flex-1 min-w-0"><span className="muted">→</span> <b>{pname(g.winnerId)}</b></span>
            <span className="text-gold-300 font-bold">{g.price ? g.price : "🎅"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ wishes

function WishItems({ items, ownerId, run, mine }: { items: WishView[]; ownerId: string; run: Run; mine?: boolean }) {
  return (
    <ul className="space-y-2">
      {items.map((w) => (
        <li key={w.id} className="card-soft p-3 flex gap-3 items-start">
          <div className="flex-1 min-w-0">
            <div className="font-semibold">{w.url ? <a href={w.url} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-gold-400/60">{w.title}</a> : w.title}</div>
            <div className="text-xs muted">{[w.price, w.note].filter(Boolean).join(" · ")}</div>
          </div>
          {mine ? (
            <button className="btn btn-ghost btn-sm" onClick={() => run({ type: "removeWish", id: w.id })} aria-label="Remove">🗑️</button>
          ) : w.reserved === "other" ? (
            <span className="chip">Taken</span>
          ) : (
            <button className={`btn btn-sm ${w.reserved === "me" ? "btn-gold" : "btn-ghost"}`} onClick={() => run({ type: "reserveWish", ownerId, id: w.id, on: w.reserved !== "me" }, w.reserved === "me" ? "Released" : "Reserved. They won't see it.")}>
              {w.reserved === "me" ? "✓ I'm getting it" : "I'll get this"}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function WishTab({ v, me, run }: { v: EventView; me: MeView; run: Run }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const others = v.people.filter((p) => p.id !== me.id);
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await run({ type: "addWish", title, url, price, note })) { setTitle(""); setUrl(""); setPrice(""); setNote(""); }
  }
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="font-display text-lg font-semibold">My wishlist</div>
        <p className="text-sm muted mb-3">Up to {v.settings.budget} {v.settings.currency}. You won&apos;t see who reserved what.</p>
        {me.wishlist.length ? <WishItems items={me.wishlist} ownerId={me.id} run={run} mine /> : <p className="text-sm muted">Nothing yet.</p>}
        <form onSubmit={add} className="mt-4 space-y-2">
          <input className="input" placeholder="I'd love… (e.g. a cozy blanket)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
          {title && (
            <div className="space-y-2 slide-up">
              <input className="input" placeholder="Link (optional)" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" />
              <div className="grid grid-cols-2 gap-2">
                <input className="input" placeholder="Price (optional)" value={price} onChange={(e) => setPrice(e.target.value)} />
                <input className="input" placeholder="Note (color, size…)" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </div>
          )}
          <button className="btn btn-primary w-full" disabled={!title.trim()}>Add wish</button>
        </form>
      </div>
      {v.wishlists && (
        <div className="card p-5">
          <div className="font-display text-lg font-semibold mb-3">Everyone&apos;s wishes</div>
          <ul className="space-y-2">
            {others.map((p: PersonView) => {
              const items = v.wishlists![p.id] ?? [];
              return (
                <li key={p.id} className="card-soft">
                  <button className="w-full flex items-center gap-3 p-3" onClick={() => setOpen(open === p.id ? null : p.id)}>
                    <Avatar p={p} size={32} />
                    <span className="flex-1 text-left font-semibold">{p.name}</span>
                    <span className="text-sm muted">{items.length} {items.length === 1 ? "wish" : "wishes"}</span>
                  </button>
                  {open === p.id && <div className="px-3 pb-3">{items.length ? <WishItems items={items} ownerId={p.id} run={run} /> : <p className="text-sm muted">No wishes yet.</p>}</div>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ my gift

function GiftTab({ v, me, run }: { v: EventView; me: MeView; run: Run }) {
  const [editing, setEditing] = useState<string | "new" | null>(me.gifts.length ? null : "new");
  const s = v.settings;
  const target = me.drew?.kind === "group" ? me.drew.group.label : me.drew?.kind === "person" ? me.drew.person.name : undefined;
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="font-display text-lg font-semibold">The gift you&apos;re bringing</div>
        <p className="text-sm muted mt-1">
          Budget: <b className="text-snow">{s.budget} {s.currency}</b>{target ? <> · For <b className="text-snow">{target}</b></> : null}. What it is stays secret: the winner finds out by unwrapping it. Hints show on the TV one by one during the auction.
        </p>
      </div>
      {me.gifts.map((g) =>
        editing === g.id ? (
          <GiftForm key={g.id} v={v} gift={g} run={run} onDone={() => setEditing(null)} />
        ) : (
          <div key={g.id} className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm muted">Lot</div>
                <div className="font-display text-5xl font-bold">#{g.number}</div>
              </div>
              <div className="flex-1">
                <div className="font-bold text-lg">{g.title}</div>
                {g.wrapping && <div className="text-sm muted">🎀 {g.wrapping}</div>}
                <ul className="text-sm mt-1">{g.hints.map((h, i) => <li key={i}>💡 {h}</li>)}</ul>
                {g.status !== "waiting" && <div className="chip mt-2">{g.status === "sold" || g.status === "assigned" ? `Went to ${v.people.find((p) => p.id === g.winnerId)?.name}${g.price ? ` for ${g.price}` : ""}` : g.status}</div>}
              </div>
            </div>
            {g.status === "waiting" && <button className="btn btn-ghost w-full mt-4" onClick={() => setEditing(g.id)}>Edit</button>}
            <p className="text-xs muted mt-3">Write <b>#{g.number}</b> on the wrapping so it matches the TV.</p>
          </div>
        ),
      )}
      {editing === "new" ? <GiftForm v={v} run={run} onDone={() => setEditing(null)} /> : !me.gifts.length && <button className="btn btn-ghost w-full" onClick={() => setEditing("new")}>+ Register my gift</button>}
    </div>
  );
}

function GiftForm({ v, gift, run, onDone }: { v: EventView; gift?: MeView["gifts"][number]; run: Run; onDone: () => void }) {
  const [title, setTitle] = useState(gift?.title ?? "");
  const [description, setDescription] = useState(gift?.description ?? "");
  const [wrapping, setWrapping] = useState(gift?.wrapping ?? "");
  const [hints, setHints] = useState<string[]>([...(gift?.hints ?? []), "", "", ""].slice(0, 3));
  const [isGag, setIsGag] = useState(!!gift?.isGag);
  const [forGroupId, setForGroupId] = useState(gift?.forGroupId ?? "");
  return (
    <form
      className="card p-5 space-y-3 slide-up"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run({ type: "saveGift", id: gift?.id, title, description, wrapping, hints, isGag, forGroupId: v.settings.drawMode === "none" ? forGroupId : undefined }, "Gift saved")) onDone();
      }}
    >
      <Field label="What is it? (secret)" hint="Only you can see this. The winner finds out by unwrapping it.">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="Bluetooth speaker" />
      </Field>
      <Field label="Details (secret, optional)">
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} placeholder="Waterproof, 10-hour battery" />
      </Field>
      <Field label="What does the wrapping look like?" hint="Shown on the TV so people can spot the box.">
        <input className="input" value={wrapping} onChange={(e) => setWrapping(e.target.value)} maxLength={80} placeholder="Small red box with a gold bow" />
      </Field>
      <div>
        <span className="label">Three hints for the TV (vague is fun)</span>
        <div className="space-y-2">
          {hints.map((h, i) => (
            <input key={i} className="input" value={h} maxLength={100} placeholder={["It makes noise", "Fits in a pocket", "Needs charging"][i]} onChange={(e) => setHints(hints.map((x, j) => (j === i ? e.target.value : x)))} />
          ))}
        </div>
      </div>
      {v.settings.drawMode === "none" && v.groups.length > 0 && (
        <div>
          <span className="label">Who is it for?</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`btn btn-sm ${!forGroupId ? "btn-gold" : "btn-ghost"}`} onClick={() => setForGroupId("")}>Anyone</button>
            {v.groups.map((g) => <button type="button" key={g.id} className={`btn btn-sm ${forGroupId === g.id ? "btn-gold" : "btn-ghost"}`} onClick={() => setForGroupId(g.id)}>{g.emoji} {g.label}</button>)}
          </div>
        </div>
      )}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isGag} onChange={(e) => setIsGag(e.target.checked)} /> It&apos;s a gag gift 😜</label>
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1">Save gift</button>
        {gift && <button type="button" className="btn btn-danger" onClick={async () => { if (confirm("Remove this gift?") && (await run({ type: "removeGift", id: gift.id }))) onDone(); }}>Remove</button>}
        <button type="button" className="btn btn-ghost" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ santa mail

function MailTab({ v, me, run }: { v: EventView; me: MeView; run: Run }) {
  const [which, setWhich] = useState<"giftee" | "santa">("giftee");
  const [text, setText] = useState("");
  const thread = me.threads.find((t) => t.with === which);
  const giftee = me.drew?.kind === "person" ? me.drew.person.name : "your giftee";
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <button className={`btn ${which === "giftee" ? "btn-gold" : "btn-ghost"}`} onClick={() => setWhich("giftee")}>To {giftee}</button>
        <button className={`btn ${which === "santa" ? "btn-gold" : "btn-ghost"}`} onClick={() => setWhich("santa")}>To my Santa</button>
      </div>
      <p className="text-sm muted text-center">{which === "giftee" ? `${giftee} sees this from “Your Secret Santa”. They never see your name.` : "Your Santa knows who you are, but you don't know who they are."}</p>
      <div className="card p-4 min-h-64 space-y-2">
        {thread?.messages.length ? (
          thread.messages.map((m) => (
            <div key={m.id} className={`flex ${m.mine ? "justify-end" : ""}`}>
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 ${m.mine ? "bg-berry-600" : "bg-white/10"}`}>
                <div className="text-xs opacity-70">{m.mine ? "You" : which === "giftee" ? giftee : "🎅 Your Secret Santa"}</div>
                {m.text}
              </div>
            </div>
          ))
        ) : (
          <Empty icon="✉️" title="No messages yet">{which === "giftee" ? "Ask a sneaky question!" : "Thank your Santa, or drop a hint."}</Empty>
        )}
      </div>
      <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "sendMessage", to: which, text })) setText(""); }}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Write a message…" />
        <button className="btn btn-primary" disabled={!text.trim()}>Send</button>
      </form>
    </div>
  );
}
