"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { startAuction, useEvent, useKeys, useTicker, fmtTime } from "@/lib/client";
import type { EventView, AdminExtras } from "@/lib/view";
import type { Settings } from "@/lib/types";
import { Avatar, Coins, Field, Logo, Qr, Toggle, useToast } from "@/components/ui";
import { lotClock, PHASE_LABEL } from "@/components/lot";

type Act = ReturnType<typeof useEvent>["act"];
type Run = (a: { type: string; [k: string]: unknown }, okMsg?: string) => Promise<boolean>;
type Tab = "start" | "people" | "draw" | "gifts" | "coins" | "auction" | "settings";

export default function AdminPage() {
  const { code: raw } = useParams<{ code: string }>();
  const code = String(raw).toUpperCase();
  const keys = useKeys(code);
  const ev = useEvent(code, { a: keys.a, k: keys.k, enabled: keys.ready && !!keys.a });
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("start");

  if (keys.ready && !keys.a)
    return (
      <main className="flex-1 grid place-items-center p-6 text-center">
        <div className="card p-8 max-w-md">
          <div className="text-5xl">🔐</div>
          <h1 className="font-display text-2xl font-bold mt-3">Host page</h1>
          <p className="muted mt-2">Open your private host link on this device to manage the event.</p>
          <a className="btn btn-ghost mt-4" href={`/e/${code}`}>Go to the player page</a>
        </div>
      </main>
    );
  if (!ev.view) return <main className="flex-1 grid place-items-center">{ev.error ?? <span className="text-6xl shake">🎁</span>}</main>;
  const v = ev.view;
  if (!v.admin) return <main className="flex-1 grid place-items-center p-6 text-center"><div><p>This host link isn&apos;t valid for {code}.</p><button className="btn btn-ghost mt-3" onClick={() => keys.update("a", null)}>Forget it</button></div></main>;

  const run: Run = async (a, okMsg) => {
    const r = await ev.act(a);
    if (!r.ok) toast.error(r.error!);
    else if (okMsg) toast.ok(okMsg);
    return r.ok;
  };
  const start = async () => {
    const r = await startAuction(ev.act);
    if (!r.ok) toast.error(r.error!);
  };
  const tabs: [Tab, string][] = [
    ["start", "🏁 Start"],
    ["people", "👥 People"],
    ["draw", "🎲 Draw"],
    ["gifts", "🎁 Gifts"],
    ["coins", "🪙 Coins & games"],
    ["auction", "🔨 Auction"],
    ["settings", "⚙️ Settings"],
  ];
  const live = v.auction.status === "running" || v.auction.status === "paused";
  return (
    <main className="flex-1">
      <header className="sticky top-0 z-20 bg-pine-950/90 backdrop-blur border-b border-white/5">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <Logo small />
          <div className="min-w-0 flex-1">
            <div className="font-bold truncate">{v.name}</div>
            <div className="text-xs muted">Host panel · code <b className="text-gold-300 tracking-widest">{v.code}</b></div>
          </div>
          <a href={`/e/${v.code}/tv`} target="_blank" className="btn btn-ghost btn-sm">📺 TV</a>
          {keys.k && <a href={`/e/${v.code}`} className="btn btn-ghost btn-sm">🙋 Me</a>}
        </div>
        <div className="max-w-5xl mx-auto px-2 flex gap-1 overflow-x-auto scrollbar-none pb-2">
          {tabs.map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} className={`btn btn-sm whitespace-nowrap ${tab === id ? "btn-gold" : "btn-ghost"}`}>
              {label}
              {id === "auction" && live && <span className="w-2 h-2 rounded-full bg-berry-500 pulse-ring" />}
            </button>
          ))}
        </div>
        {ev.error && <div className="text-center text-xs bg-berry-600/80 py-1">{ev.error}</div>}
      </header>
      <div className="max-w-5xl mx-auto px-4 py-5 pb-24">
        {tab === "start" && <StartTab v={v} ad={v.admin} run={run} go={setTab} adminKey={keys.a!} />}
        {tab === "people" && <PeopleTab v={v} ad={v.admin} run={run} toast={toast} />}
        {tab === "draw" && <DrawTab v={v} ad={v.admin} run={run} />}
        {tab === "gifts" && <GiftsTab v={v} ad={v.admin} run={run} />}
        {tab === "coins" && <CoinsTab v={v} ad={v.admin} run={run} />}
        {tab === "auction" && <AuctionTab v={v} ad={v.admin} run={run} start={start} serverNow={ev.serverNow} />}
        {tab === "settings" && <SettingsTab v={v} run={run} act={ev.act} />}
      </div>
      {toast.node}
    </main>
  );
}

const pname = (v: EventView, id?: string) => v.people.find((p) => p.id === id)?.name ?? "?";

function Section({ title, sub, children, right }: { title: string; sub?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          {sub && <p className="text-sm muted">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function CopyBtn({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-ghost btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          prompt("Copy this:", text);
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied ✓" : label}
    </button>
  );
}

function inviteMessage(v: EventView, join: string) {
  const { budget, currency, partyDate, drawMode } = v.settings;
  const day = partyDate ? new Date(partyDate).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : "";
  return [
    `🎄 ${v.name}${day ? ` · ${day}` : ""}`,
    "",
    `1. Open ${join}`,
    "2. Type your name and pick a 4-digit PIN",
    drawMode === "group" ? "3. Tap the gift box to see if you're buying for a guy or a girl. Keep it secret!" : "3. Wait for the draw, then see who you're buying for",
    `4. Buy one gift, up to ${budget} ${currency}. The Ideas tab has some`,
  ].join("\n");
}

// ------------------------------------------------------------------ start

function StartTab({ v, ad, run, go, adminKey }: { v: EventView; ad: AdminExtras; run: Run; go: (t: Tab) => void; adminKey: string }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const join = `${origin}/e/${v.code}`;
  const tv = `${origin}/e/${v.code}/tv`;
  const hostLink = `${origin}/e/${v.code}/admin?a=${adminKey}`;
  const s = v.settings;
  const checks: [boolean, string, Tab][] = [
    [v.people.length >= 3, `Guests added (${v.people.length})`, "people"],
    [s.drawMode !== "group" || v.people.every((p) => p.groupId), "Everyone is in a group", "people"],
    [s.drawMode === "none" || v.drawDone, s.drawMode === "none" ? "No draw needed" : "Draw opened", "draw"],
    [s.drawMode === "none" || (v.drawDone && v.people.every((p) => p.seenDraw)), `Everyone opened their draw (${v.people.filter((p) => p.seenDraw).length}/${v.people.length})`, "draw"],
    [v.people.every((p) => p.hasGift), `Gifts registered (${v.people.filter((p) => p.hasGift).length}/${v.people.length})`, "gifts"],
    [!!s.partyDate, "Party date set", "settings"],
  ];
  return (
    <div className="grid lg:grid-cols-[1fr_1fr] gap-4">
      <Section title="Invite your friends" sub="Share the join link (or the code) in your group chat.">
        <div className="flex gap-4 items-center">
          <Qr text={join} size={140} />
          <div className="min-w-0 space-y-2">
            <div className="font-display text-4xl font-bold tracking-[0.2em] text-gold-400">{v.code}</div>
            <div className="text-sm break-all muted">{join}</div>
            <div className="flex gap-2 flex-wrap">
              <CopyBtn text={join} label="Copy join link" />
              <CopyBtn text={inviteMessage(v, join)} label="Copy invite message" />
            </div>
          </div>
        </div>
      </Section>
      <Section title="Your checklist">
        <ul className="space-y-2">
          {checks.map(([ok, text, t]) => (
            <li key={text}>
              <button className="flex items-center gap-3 w-full text-left" onClick={() => go(t)}>
                <span className={`w-6 h-6 rounded-full grid place-items-center text-sm ${ok ? "bg-pine-600" : "border-2 border-white/25"}`}>{ok ? "✓" : ""}</span>
                <span className={ok ? "muted" : ""}>{text}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="On the night" sub="Open the TV screen on the TV's browser (or cast a laptop tab).">
        <div className="space-y-2 text-sm">
          <div className="flex items-center justify-between gap-2"><span className="break-all">{tv}</span><CopyBtn text={tv} /></div>
          <a href={`/e/${v.code}/tv`} target="_blank" className="btn btn-gold w-full">Open the TV screen</a>
          <p className="muted">Tip: open the TV screen on a device where you&apos;re signed in as host to get a small 🎛️ remote in the corner.</p>
        </div>
      </Section>
      <Section title="Keep your host link safe" sub="Anyone with it can run the event. Save it somewhere private, like a note to yourself.">
        <div className="flex gap-2 items-center"><code className="text-xs break-all muted flex-1">{hostLink.replace(adminKey, adminKey.slice(0, 4) + "…")}</code><CopyBtn text={hostLink} label="Copy host link" /></div>
        <p className="text-xs muted mt-3">Data is stored in: {ad.storage === "postgres" ? "the cloud database" : ad.storage === "file" ? "this computer (local mode)" : ad.storage}</p>
      </Section>
      {v.people.length <= 1 && v.auction.status === "setup" && (
        <Section title="Want a rehearsal?" sub="Adds 8 sample guests with gifts so you can try the draw and the auction. Remove them from People afterwards.">
          <button className="btn btn-ghost" onClick={() => run({ type: "seedDemo" }, "Sample guests added")}>Add sample guests</button>
        </Section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ people

function PeopleTab({ v, ad, run, toast }: { v: EventView; ad: AdminExtras; run: Run; toast: ReturnType<typeof useToast> }) {
  const [names, setNames] = useState("");
  const [groupId, setGroupId] = useState("");
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const lockGroups = v.drawDone && v.settings.drawMode === "group" && !ad.labels?.some((l) => l.expected !== undefined);
  return (
    <div className="space-y-4">
      <Section title="Add guests" sub="One name per line (or separated by commas). They claim their name when they open the join link.">
        <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "addPerson", names, groupId: groupId || undefined }, "Added")) setNames(""); }}>
          <textarea className="input min-h-24" value={names} onChange={(e) => setNames(e.target.value)} placeholder={"Mina\nSara\nYoussef"} />
          <div className="flex gap-2 flex-wrap items-center">
            {v.groups.length > 0 && (
              <>
                <span className="text-sm muted">Group:</span>
                <button type="button" className={`btn btn-sm ${!groupId ? "btn-gold" : "btn-ghost"}`} onClick={() => setGroupId("")}>None</button>
                {v.groups.map((g) => <button type="button" key={g.id} className={`btn btn-sm ${groupId === g.id ? "btn-gold" : "btn-ghost"}`} onClick={() => setGroupId(g.id)}>{g.emoji} {g.name}</button>)}
              </>
            )}
            <button className="btn btn-primary ml-auto" disabled={!names.trim()}>Add</button>
          </div>
        </form>
      </Section>
      <Section title={`Guests (${v.people.length})`} sub="Send someone their personal link if they lose access. It signs them straight in, so send it only to them.">
        <ul className="divide-y divide-white/5">
          {ad.people.map((p) => (
            <li key={p.id} className="py-3 flex flex-wrap items-center gap-3">
              <Avatar p={p} size={36} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{p.name} {p.isHost && <span className="chip">host</span>}</div>
                <div className="text-xs muted flex gap-2 flex-wrap">
                  <span>{p.joined ? (p.online ? "🟢 online" : `joined`) : "not joined yet"}</span>
                  <span>{p.hasWishlist ? "📝 wishlist" : "no wishlist"}</span>
                  <span>{p.hasGift ? "🎁 gift in" : "no gift yet"}</span>
                  {v.drawDone && <span>{p.seenDraw ? "👀 saw draw" : "hasn't opened draw"}</span>}
                  <span>{p.hasPin ? "🔑 PIN" : ""}</span>
                  <Coins n={p.tokens} />
                </div>
              </div>
              {v.groups.length > 0 && (
                <select className="input w-auto! py-1.5! text-sm" value={p.groupId ?? ""} disabled={lockGroups} onChange={(e) => run({ type: "editPerson", id: p.id, groupId: e.target.value })}>
                  <option value="">No group</option>
                  {v.groups.map((g) => <option key={g.id} value={g.id}>{g.emoji} {g.name}</option>)}
                </select>
              )}
              <CopyBtn text={`${origin}/e/${v.code}?k=${p.key}`} label="Personal link" />
              {p.hasPin && <button className="btn btn-ghost btn-sm" onClick={() => run({ type: "resetPin", id: p.id }, "PIN cleared")}>Reset PIN</button>}
              <button className="btn btn-ghost btn-sm" onClick={() => { const n = prompt("New name", p.name); if (n) run({ type: "editPerson", id: p.id, name: n }); }}>Rename</button>
              {!p.isHost && <button className="btn btn-danger btn-sm" onClick={() => { if (confirm(`Remove ${p.name}? Their gift and wishes go too.`)) run({ type: "removePerson", id: p.id }); else toast.ok("Kept"); }}>Remove</button>}
            </li>
          ))}
        </ul>
      </Section>
      <GroupsEditor v={v} run={run} />
    </div>
  );
}

function GroupsEditor({ v, run }: { v: EventView; run: Run }) {
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [emoji, setEmoji] = useState("⭐");
  return (
    <Section title="Groups" sub="Used by the blind draw (“you're buying for a girl”) and by the auction's group lock. Rename them however you like.">
      <ul className="space-y-2">
        {v.groups.map((g) => (
          <li key={g.id} className="card-soft p-3 flex items-center gap-3">
            <span className="text-2xl">{g.emoji}</span>
            <div className="flex-1">
              <div className="font-semibold">{g.name} <span className="muted text-sm">({v.people.filter((p) => p.groupId === g.id).length})</span></div>
              <div className="text-sm muted">Shown as “{g.label}”</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => { const n = prompt("Group name", g.name); const l = n !== null ? prompt("How it's shown when drawn", g.label) : null; if (n !== null) run({ type: "editGroup", id: g.id, name: n, label: l ?? g.label }); }}>Edit</button>
            {!v.drawDone && <button className="btn btn-danger btn-sm" onClick={() => run({ type: "removeGroup", id: g.id })}>Remove</button>}
          </li>
        ))}
      </ul>
      {!v.drawDone && (
        <form className="grid grid-cols-[4rem_1fr_1fr_auto] gap-2 mt-3" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "addGroup", name, label, emoji })) { setName(""); setLabel(""); } }}>
          <input className="input text-center" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={4} aria-label="Emoji" />
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Kids" />
          <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="a kid" />
          <button className="btn btn-ghost" disabled={!name.trim()}>Add</button>
        </form>
      )}
    </Section>
  );
}

// ------------------------------------------------------------------ draw

function DrawTab({ v, ad, run }: { v: EventView; ad: AdminExtras; run: Run }) {
  const s = v.settings;
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [twoWay, setTwoWay] = useState(true);
  const [fg, setFg] = useState("");
  const [fr, setFr] = useState("");
  const [sa, setSa] = useState("");
  const [sb, setSb] = useState("");
  const target = (id: string) => v.groups.find((g) => g.id === id) ? `${v.groups.find((g) => g.id === id)!.emoji} ${v.groups.find((g) => g.id === id)!.label}` : pname(v, id);
  const modes: [Settings["drawMode"], string, string][] = [
    ["group", "🙈 Blind group draw", "Everyone draws a group (“a guy”, “a girl”). Best with the auction."],
    ["person", "🎅 Classic draw", "Everyone draws a named person. Unlocks Santa mail and the reveal show."],
    ["none", "🎁 No draw", "Everyone brings a gift for anyone. Straight to the auction."],
  ];
  return (
    <div className="space-y-4">
      <Section title="Draw style">
        <div className="grid sm:grid-cols-3 gap-2">
          {modes.map(([m, t, d]) => (
            <button key={m} disabled={v.drawDone} onClick={() => run({ type: "updateSettings", settings: { drawMode: m } })} className={`text-left p-3 rounded-2xl border ${s.drawMode === m ? "border-gold-400 bg-gold-400/10" : "border-white/10 bg-white/5"} disabled:opacity-60`}>
              <div className="font-bold">{t}</div>
              <div className="text-sm muted">{d}</div>
            </button>
          ))}
        </div>
        {v.drawDone && <p className="text-xs muted mt-2">Clear the draw to change the style.</p>}
      </Section>

      {s.drawMode !== "none" && (
        <Section title="Rules" sub={s.drawMode === "person" ? "Exclusions stop someone drawing a person (couples, siblings, last year's match). Forced pairs fix a match." : "Forced pairs fix which group someone shops for. Exclusions only matter in a classic draw."}>
          {s.drawMode === "person" && (
            <>
              <div className="label">Can&apos;t draw</div>
              <ul className="space-y-1 mb-2">
                {ad.rules.exclusions.map((x) => (
                  <li key={x.a + x.b} className="flex items-center gap-2 text-sm card-soft px-3 py-2">
                    <span className="flex-1">{pname(v, x.a)} {x.twoWay ? "↔" : "→"} {pname(v, x.b)}</span>
                    <button className="btn btn-ghost btn-sm" disabled={v.drawDone} onClick={() => run({ type: "removeExclusion", a: x.a, b: x.b })}>✕</button>
                  </li>
                ))}
              </ul>
              {!v.drawDone && (
                <form className="flex flex-wrap gap-2 items-center" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "addExclusion", a, b, twoWay })) { setA(""); setB(""); } }}>
                  <PersonSelect v={v} value={a} onChange={setA} />
                  <span>{twoWay ? "↔" : "→"}</span>
                  <PersonSelect v={v} value={b} onChange={setB} />
                  <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={twoWay} onChange={(e) => setTwoWay(e.target.checked)} /> both ways</label>
                  <button className="btn btn-ghost btn-sm" disabled={!a || !b}>Add rule</button>
                </form>
              )}
            </>
          )}
          <div className="label mt-4">Must draw</div>
          <ul className="space-y-1 mb-2">
            {ad.rules.forced.map((f) => (
              <li key={f.giver} className="flex items-center gap-2 text-sm card-soft px-3 py-2">
                <span className="flex-1">{pname(v, f.giver)} → {target(f.recipient)}</span>
                <button className="btn btn-ghost btn-sm" disabled={v.drawDone} onClick={() => run({ type: "removeForced", giver: f.giver })}>✕</button>
              </li>
            ))}
          </ul>
          {!v.drawDone && (
            <form className="flex flex-wrap gap-2 items-center" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "addForced", giver: fg, recipient: fr })) { setFg(""); setFr(""); } }}>
              <PersonSelect v={v} value={fg} onChange={setFg} />
              <span>→</span>
              <select className="input w-auto!" value={fr} onChange={(e) => setFr(e.target.value)}>
                <option value="">Pick…</option>
                {s.drawMode === "group" ? v.groups.map((g) => <option key={g.id} value={g.id}>{g.emoji} {g.label}</option>) : v.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <button className="btn btn-ghost btn-sm" disabled={!fg || !fr}>Add rule</button>
            </form>
          )}
        </Section>
      )}

      {s.drawMode === "group" && (!v.drawDone || ad.labels?.some((l) => l.expected !== undefined)) && <SelfDraw v={v} ad={ad} run={run} />}
      {v.drawDone && s.drawMode === "group" && ad.labels && <GiftBalance v={v} labels={ad.labels} />}

      {s.drawMode !== "none" && (
        <Section
          title={v.drawDone ? `Opened at ${fmtTime(v.drawAt!)}` : s.drawMode === "group" ? "Or draw for everyone at once" : "Draw names"}
          sub={v.drawDone ? `${v.people.filter((p) => p.seenDraw).length} of ${v.people.length} have opened their draw.` : ad.feasibility.ok ? "Everything checks out. Draw when everyone has joined." : ad.feasibility.message}
          right={
            v.drawDone ? (
              <button className="btn btn-danger btn-sm" disabled={v.auction.status !== "setup"} onClick={() => confirm("Clear the draw? Everyone will get a new match.") && run({ type: "clearDraw" }, "Draw cleared")}>Clear</button>
            ) : (
              <button className="btn btn-primary" disabled={!ad.feasibility.ok} onClick={() => run({ type: "runDraw" }, "Names drawn!")}>🎲 Draw now</button>
            )
          }
        >
          {v.drawDone && (
            <>
              <Toggle checked={s.showDrawToHost} onChange={(x) => run({ type: "updateSettings", settings: { showDrawToHost: x } })} label="Show me who drew whom (and what everyone brought)" hint="Off keeps it a surprise for you too. Turn on only if you need to fix something." />
              {ad.assignments && (
                <ul className="grid sm:grid-cols-2 gap-2 mt-2">
                  {Object.entries(ad.assignments).map(([g, r]) => (
                    <li key={g} className="card-soft px-3 py-2 text-sm flex justify-between"><span>{pname(v, g)}</span><span>→ {target(r)}</span></li>
                  ))}
                </ul>
              )}
              {ad.assignments && v.auction.status === "setup" && (
                <form className="flex flex-wrap gap-2 items-center mt-3" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "swapDraw", a: sa, b: sb }, "Swapped")) { setSa(""); setSb(""); } }}>
                  <span className="text-sm muted">Swap matches:</span>
                  <PersonSelect v={v} value={sa} onChange={setSa} />
                  <span>⇄</span>
                  <PersonSelect v={v} value={sb} onChange={setSb} />
                  <button className="btn btn-ghost btn-sm" disabled={!sa || !sb}>Swap</button>
                </form>
              )}
            </>
          )}
        </Section>
      )}
    </div>
  );
}

function SelfDraw({ v, ad, run }: { v: EventView; ad: AdminExtras; run: Run }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  const open = v.drawDone;
  const joined = (id: string) => v.people.filter((p) => p.groupId === id).length;
  const value = (id: string) => typed[id] ?? String(ad.labels?.find((l) => l.groupId === id)?.expected ?? "");
  return (
    <Section
      title={open ? "The draw is open" : "Let everyone draw for themselves"}
      sub={open ? "Each guest draws when they join. Correct these numbers if your guest list changes." : "Type how many people you expect. Each guest then draws as soon as they join, so they can start shopping."}
    >
      <form
        className="flex flex-wrap gap-3 items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          const expected = Object.fromEntries(v.groups.map((g) => [g.id, Number(value(g.id))]));
          if (await run({ type: "openSelfDraw", expected }, open ? "Numbers updated" : "The draw is open")) setTyped({});
        }}
      >
        {v.groups.map((g) => (
          <label key={g.id} className="block">
            <span className="label">{g.emoji} {g.name} ({joined(g.id)} joined)</span>
            <input className="input w-28!" type="number" inputMode="numeric" min={0} max={200} required value={value(g.id)} onChange={(e) => setTyped({ ...typed, [g.id]: e.target.value })} />
          </label>
        ))}
        <button className={`btn ${open ? "btn-ghost" : "btn-primary"}`}>{open ? "Update numbers" : "🎲 Open the draw"}</button>
      </form>
    </Section>
  );
}

function GiftBalance({ v, labels }: { v: EventView; labels: NonNullable<AdminExtras["labels"]> }) {
  const waiting = v.people.filter((p) => !p.seenDraw).length;
  const uneven = waiting === 0 && labels.some((l) => l.dealt !== l.members);
  return (
    <Section title="Do the gifts match the guests?" sub={waiting ? `${waiting} of ${v.people.length} still have to draw or open it.` : "Everyone has drawn."}>
      <ul className="grid sm:grid-cols-2 gap-2">
        {labels.map((l) => {
          const g = v.groups.find((x) => x.id === l.groupId)!;
          return <li key={l.groupId} className="card-soft px-3 py-2 text-sm flex justify-between"><span>{g.emoji} {g.name}</span><span>{l.members} joined · {l.dealt} gifts coming</span></li>;
        })}
      </ul>
      {uneven && <p role="alert" className="text-sm text-gold-300 mt-3">The numbers don&apos;t match, so someone could miss out. Ask one or two people to switch, or turn off the group lock in Settings so anyone can bid on anything.</p>}
    </Section>
  );
}

function PersonSelect({ v, value, onChange }: { v: EventView; value: string; onChange: (x: string) => void }) {
  return (
    <select className="input w-auto!" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Pick…</option>
      {v.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

// ------------------------------------------------------------------ gifts

function GiftsTab({ v, ad, run }: { v: EventView; ad: AdminExtras; run: Run }) {
  const order = v.auction.status === "setup" ? orderedGifts(v, ad) : ad.gifts;
  const [forP, setForP] = useState("");
  const [title, setTitle] = useState("");
  const missing = v.people.filter((p) => !p.hasGift);
  return (
    <div className="space-y-4">
      <Section
        title={`Gifts (${ad.gifts.length})`}
        sub="This is the auction order. Lot numbers stay the same; write them on the wrapping."
        right={v.auction.status === "setup" && <button className="btn btn-ghost btn-sm" onClick={() => run({ type: "setOrder", shuffle: true }, "Shuffled")}>🔀 Shuffle order</button>}
      >
        <ul className="space-y-2">
          {order.map((g, i) => {
            const grp = v.groups.find((x) => x.id === g.forGroupId);
            return (
              <li key={g.id} className="card-soft p-3 flex items-center gap-3">
                <span className="font-display text-2xl font-bold w-12">#{g.number}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{g.title}{g.isGag ? " 😜" : ""}</div>
                  <div className="text-xs muted">
                    {g.broughtBy ? `from ${pname(v, g.broughtBy)}` : "bringer hidden"}{grp ? ` · for ${grp.label}` : ""}{g.wrapping ? ` · 🎀 ${g.wrapping}` : ""}
                    {g.status !== "waiting" && ` · ${g.status}${g.winnerId ? ` → ${pname(v, g.winnerId)}` : ""}${g.price ? ` (${g.price})` : ""}`}
                  </div>
                </div>
                {v.auction.status === "setup" && (
                  <div className="flex gap-1">
                    <button className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => run({ type: "setOrder", order: move(order.map((x) => x.id), i, -1) })}>↑</button>
                    <button className="btn btn-ghost btn-sm" disabled={i === order.length - 1} onClick={() => run({ type: "setOrder", order: move(order.map((x) => x.id), i, 1) })}>↓</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {!ad.gifts.length && <p className="muted text-sm">No gifts yet. Guests register theirs from the “My gift” tab.</p>}
      </Section>
      {missing.length > 0 && v.auction.status === "setup" && (
        <Section title="Register a gift for someone" sub={`Still missing: ${missing.map((p) => p.name).join(", ")}. Useful for guests who won't use the app.`}>
          <form className="flex flex-wrap gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "saveGift", broughtBy: forP, title, hints: [] }, "Gift added")) { setTitle(""); setForP(""); } }}>
            <select className="input w-auto!" value={forP} onChange={(e) => setForP(e.target.value)}>
              <option value="">Brought by…</option>
              {missing.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <input className="input flex-1 min-w-40" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What it is (optional detail)" />
            <button className="btn btn-ghost" disabled={!forP || !title.trim()}>Add</button>
          </form>
        </Section>
      )}
    </div>
  );
}

function orderedGifts(v: EventView, ad: AdminExtras) {
  // server keeps order in auction.upcoming during setup (numbers); map back to gifts
  const byNum = new Map(ad.gifts.map((g) => [g.number, g]));
  const list = v.auction.upcoming.map((u) => byNum.get(u.number)).filter(Boolean) as AdminExtras["gifts"];
  for (const g of ad.gifts) if (!list.includes(g)) list.push(g);
  return list;
}
function move(ids: string[], i: number, d: number) {
  const a = ids.slice();
  [a[i], a[i + d]] = [a[i + d], a[i]];
  return a;
}

// ------------------------------------------------------------------ coins & games

function CoinsTab({ v, ad, run }: { v: EventView; ad: AdminExtras; run: Run }) {
  const s = v.settings;
  const [gameId, setGameId] = useState(ad.games[0]?.id ?? "");
  const [placings, setPlacings] = useState<string[]>([]);
  const [amt, setAmt] = useState(20);
  const [who, setWho] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [gName, setGName] = useState("");
  const [gPrizes, setGPrizes] = useState("50 30 20");
  const game = ad.games.find((g) => g.id === gameId);
  useEffect(() => setPlacings([]), [gameId]);
  return (
    <div className="space-y-4">
      <Section title="How coins work">
        <div className="grid sm:grid-cols-3 gap-2">
          {([["fixed", "Fixed start", "Everyone gets the same amount."], ["earned", "Earned only", "Start at zero, win coins in games."], ["both", "Both", "A starting amount plus game prizes."]] as const).map(([m, t, d]) => (
            <button key={m} onClick={() => run({ type: "updateSettings", settings: { tokenMode: m } })} className={`text-left p-3 rounded-2xl border ${s.tokenMode === m ? "border-gold-400 bg-gold-400/10" : "border-white/10 bg-white/5"}`}>
              <div className="font-bold">{t}</div>
              <div className="text-sm muted">{d}</div>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3">
          {s.tokenMode !== "earned" && <NumberSetting label="Starting coins" value={s.startTokens} onSave={(x) => run({ type: "updateSettings", settings: { startTokens: x } })} />}
          <TextSetting label="Coin name" value={s.tokenName} onSave={(x) => run({ type: "updateSettings", settings: { tokenName: x } })} />
        </div>
      </Section>

      <Section title="Award a game" sub="Pick the game, tap the winners in order (1st, 2nd, 3rd…), then award.">
        <div className="flex flex-wrap gap-2 mb-3">
          {ad.games.map((g) => (
            <button key={g.id} className={`btn btn-sm ${gameId === g.id ? "btn-gold" : "btn-ghost"}`} onClick={() => setGameId(g.id)}>{g.emoji} {g.name} <span className="opacity-70">({g.prizes.join("/")})</span></button>
          ))}
        </div>
        {game && (
          <>
            <div className="flex flex-wrap gap-2">
              {v.people.map((p) => {
                const i = placings.indexOf(p.id);
                return (
                  <button key={p.id} className={`chip py-1.5! ${i >= 0 ? "bg-gold-400! text-pine-950" : ""}`} onClick={() => setPlacings(i >= 0 ? placings.filter((x) => x !== p.id) : placings.length < game.prizes.length ? [...placings, p.id] : placings)}>
                    {i >= 0 ? `${i + 1}. ` : ""}{p.emoji} {p.name}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2 mt-3">
              <span className="text-sm muted flex-1">{placings.map((p, i) => `${pname(v, p)} +${game.prizes[i]}`).join(", ") || "Nobody picked yet"}</span>
              <button className="btn btn-primary" disabled={!placings.length} onClick={async () => { if (await run({ type: "awardGame", gameId, placings }, "Coins awarded")) setPlacings([]); }}>🏆 Award</button>
            </div>
          </>
        )}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm muted">Add or remove games</summary>
          <form className="flex flex-wrap gap-2 mt-2" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "saveGame", name: gName, prizes: gPrizes })) setGName(""); }}>
            <input className="input flex-1 min-w-36" placeholder="Game name" value={gName} onChange={(e) => setGName(e.target.value)} />
            <input className="input w-36!" placeholder="Prizes: 50 30 20" value={gPrizes} onChange={(e) => setGPrizes(e.target.value)} />
            <button className="btn btn-ghost" disabled={!gName.trim()}>Add game</button>
          </form>
          <ul className="mt-2 space-y-1">{ad.games.map((g) => <li key={g.id} className="flex justify-between text-sm card-soft px-3 py-1.5"><span>{g.emoji} {g.name} · {g.prizes.join(" / ")}</span><button className="muted" onClick={() => run({ type: "removeGame", id: g.id })}>✕</button></li>)}</ul>
        </details>
      </Section>

      <Section title="Give or take coins" sub="For a bonus round, a penalty, or fixing a mistake.">
        <div className="flex flex-wrap gap-2">
          <button className="chip py-1.5!" onClick={() => setWho(who.length === v.people.length ? [] : v.people.map((p) => p.id))}>{who.length === v.people.length ? "Clear" : "Everyone"}</button>
          {v.people.map((p) => (
            <button key={p.id} className={`chip py-1.5! ${who.includes(p.id) ? "bg-gold-400! text-pine-950" : ""}`} onClick={() => setWho(who.includes(p.id) ? who.filter((x) => x !== p.id) : [...who, p.id])}>{p.emoji} {p.name}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mt-3 items-center">
          <input className="input w-28!" type="number" value={amt} onChange={(e) => setAmt(Number(e.target.value))} />
          <input className="input flex-1 min-w-36" placeholder="Reason (e.g. Best dancer)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn btn-gold" disabled={!who.length || !amt} onClick={async () => { if (await run({ type: "award", pids: who, amount: amt, reason }, "Done")) { setWho([]); setReason(""); } }}>{amt >= 0 ? `+${amt}` : amt} to {who.length}</button>
        </div>
      </Section>

      <Section title="Balances">
        <ul className="grid sm:grid-cols-2 gap-2">
          {v.people.slice().sort((a, b) => b.tokens - a.tokens).map((p) => (
            <li key={p.id} className="card-soft px-3 py-2 flex items-center gap-2"><Avatar p={p} size={28} /><span className="flex-1">{p.name}</span><Coins n={p.tokens} /></li>
          ))}
        </ul>
        {ad.ledger.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm muted">History ({ad.ledger.length})</summary>
            <ul className="text-sm mt-2 space-y-1">{ad.ledger.slice().reverse().map((e) => <li key={e.id} className="flex justify-between gap-2"><span>{fmtTime(e.at)} · {pname(v, e.pid)} · {e.reason}</span><b className={e.amount >= 0 ? "text-green-300" : "text-berry-500"}>{e.amount >= 0 ? "+" : ""}{e.amount}</b></li>)}</ul>
          </details>
        )}
      </Section>
    </div>
  );
}

// ------------------------------------------------------------------ auction control

function AuctionTab({ v, ad, run, start, serverNow }: { v: EventView; ad: AdminExtras; run: Run; start: () => void; serverNow: () => number }) {
  useTicker(250);
  const a = v.auction;
  const lot = a.lot;
  const c = lot ? lotClock(lot, serverNow()) : null;
  const top = lot?.bids[lot.bids.length - 1];
  const [note, setNote] = useState("Game time!");
  return (
    <div className="space-y-4">
      <Section title="TV screen" sub="Choose what the TV shows. During the auction it switches automatically.">
        <div className="flex flex-wrap gap-2">
          {([["lobby", "🏠 Welcome / join"], ["auction", "🔨 Auction"], ["leaderboard", "🏆 Leaderboard"], ["reveal", "🎅 Santa reveal"]] as const).map(([sc, label]) => (
            <button key={sc} className={`btn btn-sm ${v.tvScene === sc ? "btn-gold" : "btn-ghost"}`} onClick={() => run({ type: "setScene", scene: sc })}>{label}</button>
          ))}
        </div>
        {v.tvScene === "reveal" && (
          <div className="flex gap-2 mt-3">
            <button className="btn btn-primary" onClick={() => run({ type: "revealNext" })}>Reveal the next Santa</button>
            <button className="btn btn-ghost" onClick={() => run({ type: "revealReset" })}>Start over</button>
          </div>
        )}
      </Section>

      <Section
        title={a.status === "setup" ? "Ready when you are" : a.status === "running" ? "Auction is live" : a.status === "paused" ? "Paused" : "Auction finished"}
        sub={`${a.done} of ${a.total} lots done`}
        right={
          a.status === "setup" ? (
            <button className="btn btn-primary" disabled={!a.total} onClick={start}>▶ Start auction</button>
          ) : a.status === "running" ? (
            <button className="btn btn-ghost" onClick={() => run({ type: "pauseAuction", note })}>⏸ Pause bidding</button>
          ) : a.status === "paused" ? (
            <button className="btn btn-gold" onClick={() => run({ type: "resumeAuction" })}>▶ Resume</button>
          ) : null
        }
      >
        {a.status === "running" && (
          <div className="flex gap-2 items-center mb-3">
            <span className="text-sm muted">Pause message:</span>
            <input className="input flex-1" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} />
          </div>
        )}
        {lot && c && (
          <div className="card-soft p-4">
            <div className="flex items-center gap-3">
              <span className="font-display text-4xl font-bold">#{lot.gift.number}</span>
              <div className="flex-1">
                <div className="font-bold text-lg">{PHASE_LABEL[c.phase]}</div>
                <div className="text-sm muted">{top ? `${pname(v, top.pid)} leads with ${top.amount}` : `No bids · ${lot.eligibleCount} can bid`}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              {!lot.settledAt && <button className="btn btn-ghost btn-sm" disabled={!lot.bids.length} onClick={() => run({ type: "undoBid" }, "Last bid removed")}>↩ Undo last bid</button>}
              {!lot.settledAt && <button className="btn btn-ghost btn-sm" disabled={!lot.bids.length} onClick={() => run({ type: "sellNow" })}>🔨 Sell now</button>}
              {!lot.settledAt && <button className="btn btn-ghost btn-sm" onClick={() => confirm("Skip this lot? It goes to Santa's choice at the end.") && run({ type: "skipLot" })}>⏭ Skip lot</button>}
              {lot.settledAt && <button className="btn btn-gold btn-sm" onClick={() => run({ type: "nextLot" })}>{lot.trade ? "⏭ Skip trade window" : "Next lot now"}</button>}
            </div>
          </div>
        )}
        {a.status === "setup" && (
          <ul className="text-sm space-y-1 muted">
            <li>• Lots open for {v.settings.openingSecs}s, then “going once / twice / three times” every {v.settings.stepSecs}s. Any bid restarts the count.</li>
            {v.settings.oneWinPerPerson && <li>• After a sale there are 30 seconds to trade: a winner offers their gift, and someone without one takes it for the same coins.</li>}
            <li>• Every lot has a time limit, so the whole auction takes about 45 minutes at most, not counting pauses.</li>
            <li>• {v.settings.oneWinPerPerson ? "One gift per person, and the app keeps a gift for everyone." : "People can win more than one gift."}</li>
            {v.settings.drawMode === "group" && v.settings.groupLock && <li>• Only the matching group can bid on each lot.</li>}
            <li>• Everything runs by itself. You can pause for games and resume any time.</li>
          </ul>
        )}
        {a.status !== "setup" && (
          <button className="btn btn-danger btn-sm mt-4" onClick={() => confirm("Reset the auction? All results are cleared and coins refunded.") && run({ type: "resetAuction" }, "Auction reset")}>Reset auction</button>
        )}
      </Section>

      {a.sold.length > 0 && (
        <Section title="Results">
          <ul className="space-y-1 text-sm">
            {a.sold.map((g) => <li key={g.id} className="flex justify-between card-soft px-3 py-2"><span>Lot #{g.number} → <b>{pname(v, g.winnerId)}</b></span><span className="text-gold-300">{g.price || "🎅"}</span></li>)}
          </ul>
        </Section>
      )}
      {!ad && null}
    </div>
  );
}

// ------------------------------------------------------------------ settings

function NumberSetting({ label, value, onSave, hint }: { label: string; value: number; onSave: (x: number) => void; hint?: string }) {
  const [x, setX] = useState(String(value));
  useEffect(() => setX(String(value)), [value]);
  return (
    <Field label={label} hint={hint}>
      <input className="input" type="number" value={x} onChange={(e) => setX(e.target.value)} onBlur={() => Number(x) !== value && onSave(Number(x))} />
    </Field>
  );
}
function TextSetting({ label, value, onSave, type = "text" }: { label: string; value: string; onSave: (x: string) => void; type?: string }) {
  const [x, setX] = useState(value);
  useEffect(() => setX(value), [value]);
  return (
    <Field label={label}>
      <input className="input" type={type} value={x} onChange={(e) => setX(e.target.value)} onBlur={() => x !== value && onSave(x)} />
    </Field>
  );
}

function SettingsTab({ v, run }: { v: EventView; run: Run; act: Act }) {
  const s = v.settings;
  const set = (patch: Partial<Settings>) => run({ type: "updateSettings", settings: patch }, "Saved");
  const localDate = s.partyDate ? toLocalInput(s.partyDate) : "";
  return (
    <div className="space-y-4">
      <Section title="Event">
        <div className="grid sm:grid-cols-2 gap-3">
          <TextSetting label="Name" value={v.name} onSave={(x) => run({ type: "updateSettings", name: x, settings: {} }, "Saved")} />
          <TextSetting label="Party date and time" type="datetime-local" value={localDate} onSave={(x) => set({ partyDate: x ? new Date(x).toISOString() : "" })} />
          <NumberSetting label="Gift budget" value={s.budget} onSave={(x) => set({ budget: x })} />
          <TextSetting label="Currency" value={s.currency} onSave={(x) => set({ currency: x })} />
        </div>
        <Toggle checked={s.wishlistsPublic} onChange={(x) => set({ wishlistsPublic: x })} label="Everyone can see everyone's wishlist" hint="Useful with the blind draw, since you don't know exactly who you're buying for." />
      </Section>
      <Section title="Auction timing" sub="Defaults work well for 8 to 20 people.">
        <div className="grid sm:grid-cols-3 gap-3">
          <NumberSetting label="Time for the first bid (s)" value={s.openingSecs} onSave={(x) => set({ openingSecs: x })} />
          <NumberSetting label="Each “going…” step (s)" value={s.stepSecs} onSave={(x) => set({ stepSecs: x })} />
          <NumberSetting label="Show the sold gift for (s)" value={s.revealSecs} onSave={(x) => set({ revealSecs: x })} />
          <NumberSetting label="Opening bid" value={s.startingBid} onSave={(x) => set({ startingBid: x })} />
          <NumberSetting label="Minimum raise" value={s.minIncrement} onSave={(x) => set({ minIncrement: x })} />
          <NumberSetting label="New hint every (s)" value={s.hintEverySecs} onSave={(x) => set({ hintEverySecs: x })} />
        </div>
      </Section>
      <Section title="Auction rules">
        <Toggle checked={s.oneWinPerPerson} onChange={(x) => set({ oneWinPerPerson: x })} label="One gift per person, everyone goes home with one" hint="Winners stop bidding, and the app blocks a bid that would leave someone without a gift." />
        <Toggle checked={s.noOwnGift} onChange={(x) => set({ noOwnGift: x })} label="No bidding on the gift you brought" />
        <Toggle checked={s.groupLock} onChange={(x) => set({ groupLock: x })} label="Group lock" hint="With the blind draw, only girls bid on “for a girl” lots, and so on." />
        <Toggle checked={s.autoAdvance} onChange={(x) => set({ autoAdvance: x })} label="Move to the next lot automatically" hint="Off means you tap “Next lot” after each sale." />
        <Toggle checked={s.voice} onChange={(x) => set({ voice: x })} label="Auctioneer voice on the TV" />
        <Toggle checked={s.sounds} onChange={(x) => set({ sounds: x })} label="Sound effects on the TV" />
      </Section>
    </div>
  );
}

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
