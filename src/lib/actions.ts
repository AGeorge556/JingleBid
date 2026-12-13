// Every write goes through here: one action = one locked transaction on the event document.
import type { EventDoc, Gift, ID, Participant, Settings } from "./types";
import {
  GameError, addParticipant, mustP, findP, pushFeed, addLedger, runDraw, openSelfDraw, drawLabel, applyDrawToGift, startAuction, giftShortage, pauseAuction,
  resumeAuction, placeBid, offerGift, takeGift, undoLastBid, resetAuction, nextLotNow, skipLot, sellNow, renumberGifts, tick, balance,
} from "./game";
import { newId, clampStr, clampInt, safeUrl, hashPin, shuffle, EMOJIS } from "./util";

export interface Actor {
  pid?: ID; // participant (by personal key)
  admin: boolean;
}

export type ActionInput = { type: string; [k: string]: unknown };
export type ActionResult = Record<string, unknown> | void;

function requireAdmin(actor: Actor) {
  if (!actor.admin) throw new GameError("Only the host can do that.", 403);
}
function requirePlayer(actor: Actor): ID {
  if (!actor.pid) throw new GameError("Please join the event first.", 401);
  return actor.pid;
}
function str(v: unknown, max = 200) {
  return clampStr(v, max);
}
function gift(doc: EventDoc, id: unknown): Gift {
  const g = doc.gifts.find((x) => x.id === id);
  if (!g) throw new GameError("Gift not found.", 404);
  return g;
}
function ensureSetup(doc: EventDoc, what: string) {
  if (doc.auction.status !== "setup") throw new GameError(`The auction already started, so ${what} is locked. Reset the auction to change it.`);
}

const SETTING_LIMITS: Partial<Record<keyof Settings, [number, number]>> = {
  budget: [0, 1_000_000],
  startTokens: [0, 100_000],
  openingSecs: [5, 300],
  stepSecs: [2, 30],
  revealSecs: [3, 120],
  minIncrement: [1, 10_000],
  startingBid: [0, 10_000],
  hintEverySecs: [2, 120],
};

const MAX_PIN_MISSES = 5;
const PIN_LOCK_MS = 10 * 60_000;

/** Signs in with a PIN. Misses are counted on the person, so the caller must save the event even when this throws. */
function checkPin(doc: EventDoc, p: Participant, pin: string, now: number) {
  if (p.pinLockedUntil && now < p.pinLockedUntil)
    throw new GameError("Too many wrong PINs. Wait 10 minutes, or ask the host for your personal link.", 429);
  if (p.pinHash === hashPin(doc.id, pin)) {
    p.pinMisses = undefined;
    p.pinLockedUntil = undefined;
    return;
  }
  p.pinMisses = (p.pinMisses ?? 0) + 1;
  if (p.pinMisses >= MAX_PIN_MISSES) {
    p.pinMisses = undefined;
    p.pinLockedUntil = now + PIN_LOCK_MS;
  }
  throw new GameError("That PIN doesn't match. Ask the host for your personal link.", 401);
}

/** Join or sign in. Public (no key). */
export function joinEvent(doc: EventDoc, input: ActionInput, now = Date.now()): { key: string; pid: ID } {
  const name = str(input.name, 40);
  const pin = str(input.pin, 8);
  if (pin && !/^\d{4,8}$/.test(pin)) throw new GameError("Your PIN should be 4 to 8 digits.");
  const existing = doc.participants.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    // pre-added by the host and never claimed: first person to claim sets the PIN
    if (!existing.pinHash && !existing.lastSeenAt) {
      if (pin) existing.pinHash = hashPin(doc.id, pin);
      existing.lastSeenAt = now;
      if (input.groupId && !existing.groupId && doc.groups.some((g) => g.id === input.groupId)) existing.groupId = input.groupId as ID;
      pushFeed(doc, `${existing.emoji} ${existing.name} joined`, "👋", now);
      return { key: existing.key, pid: existing.id };
    }
    if (existing.pinHash && pin) {
      checkPin(doc, existing, pin, now);
      existing.lastSeenAt = now;
      return { key: existing.key, pid: existing.id };
    }
    if (existing.pinHash) throw new GameError(`${existing.name} already joined. Type your PIN to sign in.`, 401);
    throw new GameError(`${existing.name} already joined without a PIN. Ask the host for your personal link.`, 401);
  }
  if (input.signInOnly) throw new GameError(`Nobody called ${name} has joined yet.`, 404);
  const p = addParticipant(doc, name, input.groupId as ID | undefined, now);
  if (pin) p.pinHash = hashPin(doc.id, pin);
  p.lastSeenAt = now;
  pushFeed(doc, `${p.emoji} ${p.name} joined`, "👋", now);
  return { key: p.key, pid: p.id };
}

export function applyAction(doc: EventDoc, actor: Actor, input: ActionInput, now = Date.now()): ActionResult {
  tick(doc, now);
  const me = actor.pid ? findP(doc, actor.pid) : undefined;
  if (me) me.lastSeenAt = now;
  const s = doc.settings;

  switch (input.type) {
    // ------------------------------------------------------------ presence
    case "ping":
      return;

    // ------------------------------------------------------------ player: profile & wishlist
    case "setProfile": {
      const p = mustP(doc, requirePlayer(actor));
      const pr = (input.profile ?? {}) as Record<string, unknown>;
      p.profile = {
        likes: str(pr.likes, 300),
        dislikes: str(pr.dislikes, 300),
        sizes: str(pr.sizes, 120),
        colors: str(pr.colors, 120),
        allergies: str(pr.allergies, 200),
      };
      if (input.emoji && EMOJIS.includes(String(input.emoji))) p.emoji = String(input.emoji);
      if (input.groupId !== undefined && !doc.draw?.assignments[p.id]) {
        const gid = String(input.groupId);
        p.groupId = doc.groups.some((g) => g.id === gid) ? gid : undefined;
      }
      return;
    }
    case "setPin": {
      const p = mustP(doc, requirePlayer(actor));
      const pin = str(input.pin, 8);
      if (!/^\d{4,8}$/.test(pin)) throw new GameError("Your PIN should be 4 to 8 digits.");
      p.pinHash = hashPin(doc.id, pin);
      return;
    }
    case "addWish": {
      const p = mustP(doc, requirePlayer(actor));
      const title = str(input.title, 120);
      if (!title) throw new GameError("Give the wish a name.");
      if (p.wishlist.length >= 30) throw new GameError("That's a long list! 30 wishes max.");
      p.wishlist.push({ id: newId("w_"), title, url: safeUrl(input.url), price: str(input.price, 30) || undefined, note: str(input.note, 300) || undefined, createdAt: now });
      if (p.wishlist.length === 1) pushFeed(doc, `${p.name} started a wishlist`, "📝", now);
      return;
    }
    case "editWish": {
      const p = mustP(doc, requirePlayer(actor));
      const w = p.wishlist.find((x) => x.id === input.id);
      if (!w) throw new GameError("Wish not found.", 404);
      w.title = str(input.title, 120) || w.title;
      w.url = safeUrl(input.url);
      w.price = str(input.price, 30) || undefined;
      w.note = str(input.note, 300) || undefined;
      return;
    }
    case "removeWish": {
      const p = mustP(doc, requirePlayer(actor));
      p.wishlist = p.wishlist.filter((x) => x.id !== input.id);
      return;
    }
    case "reserveWish": {
      const pid = requirePlayer(actor);
      const owner = mustP(doc, String(input.ownerId));
      if (owner.id === pid) throw new GameError("You can't reserve your own wish.");
      const w = owner.wishlist.find((x) => x.id === input.id);
      if (!w) throw new GameError("Wish not found.", 404);
      if (input.on) {
        if (w.reservedBy && w.reservedBy !== pid) throw new GameError("Someone else is already getting this.");
        w.reservedBy = pid;
      } else if (w.reservedBy === pid) w.reservedBy = undefined;
      return;
    }

    // ------------------------------------------------------------ player: draw & messages
    case "seeDraw": {
      const pid = requirePlayer(actor);
      if (!doc.draw?.assignments[pid]) throw new GameError("The names haven't been drawn yet.");
      if (!doc.draw.seenBy.includes(pid)) doc.draw.seenBy.push(pid);
      return;
    }
    case "drawLabel": {
      drawLabel(doc, requirePlayer(actor));
      return;
    }
    case "sendMessage": {
      const pid = requirePlayer(actor);
      if (s.drawMode !== "person" || !doc.draw) throw new GameError("Santa mail opens after a person draw.");
      const text = str(input.text, 500);
      if (!text) return;
      if (doc.messages.length > 3000) throw new GameError("Mailbox is full.");
      if (input.to === "giftee") {
        const r = doc.draw.assignments[pid];
        if (!r) throw new GameError("You didn't draw anyone.");
        doc.messages.push({ id: newId("m_"), giverId: pid, recipientId: r, fromGiver: true, text, at: now });
      } else {
        const santa = Object.entries(doc.draw.assignments).find(([, r]) => r === pid)?.[0];
        if (!santa) throw new GameError("You don't have a Santa yet.");
        doc.messages.push({ id: newId("m_"), giverId: santa, recipientId: pid, fromGiver: false, text, at: now });
      }
      return;
    }

    // ------------------------------------------------------------ player (or host): my gift
    case "saveGift": {
      const pid = actor.admin && input.broughtBy ? String(input.broughtBy) : requirePlayer(actor);
      const bringer = mustP(doc, pid);
      let g = input.id ? doc.gifts.find((x) => x.id === input.id) : undefined;
      if (g && g.broughtBy !== pid && !actor.admin) throw new GameError("That's not your gift.", 403);
      if (g && g.status !== "waiting") throw new GameError("This gift is already in the auction.");
      if (!g) {
        // the host can still add a spare gift for someone
        if (!actor.admin && doc.gifts.some((x) => x.broughtBy === pid)) throw new GameError("You already registered your gift. Edit that one instead.");
        g = { id: newId("gf_"), number: 0, broughtBy: pid, title: "", hints: [], status: "waiting", createdAt: now };
        doc.gifts.push(g);
        renumberGifts(doc);
        if (doc.auction.status !== "setup") doc.auction.order.push(g.id);
        pushFeed(doc, `${bringer.name} registered a gift`, "🎁", now);
      }
      const title = str(input.title, 120);
      if (!title) throw new GameError("Tell us what the gift is (only you will see it).");
      g.title = title;
      g.description = str(input.description, 400) || undefined;
      g.wrapping = str(input.wrapping, 80) || undefined;
      g.isGag = !!input.isGag;
      g.hints = Array.isArray(input.hints) ? input.hints.map((h) => str(h, 100)).filter(Boolean).slice(0, 3) : [];
      if (s.drawMode === "none" && input.forGroupId !== undefined) {
        const gid = String(input.forGroupId);
        g.forGroupId = doc.groups.some((x) => x.id === gid) ? gid : undefined;
      }
      applyDrawToGift(doc, g);
      return { giftId: g.id };
    }
    case "removeGift": {
      const g = gift(doc, input.id);
      if (!actor.admin && g.broughtBy !== actor.pid) throw new GameError("That's not your gift.", 403);
      if (g.status !== "waiting") throw new GameError("This gift is already in the auction.");
      doc.gifts = doc.gifts.filter((x) => x.id !== g.id);
      doc.auction.order = doc.auction.order.filter((x) => x !== g.id);
      return;
    }

    // ------------------------------------------------------------ player: bidding
    case "bid": {
      const pid = requirePlayer(actor);
      placeBid(doc, pid, Number(input.amount), now);
      return;
    }

    // ------------------------------------------------------------ player: trading
    case "offerGift":
      offerGift(doc, requirePlayer(actor), !!input.on, now);
      return;
    case "takeGift":
      takeGift(doc, requirePlayer(actor), String(input.giftId), now);
      return;

    // ------------------------------------------------------------ host: event & settings
    case "updateSettings": {
      requireAdmin(actor);
      const patch = (input.settings ?? {}) as Partial<Settings>;
      const next: Settings = { ...s };
      for (const [k, v] of Object.entries(patch) as [keyof Settings, unknown][]) {
        if (!(k in s) && k !== "partyDate") continue; // a new event has no date yet
        const cur = s[k];
        if (typeof cur === "number") {
          const [lo, hi] = SETTING_LIMITS[k] ?? [0, 1_000_000];
          (next as unknown as Record<string, unknown>)[k] = clampInt(v, lo, hi, cur);
        } else if (typeof cur === "boolean") (next as unknown as Record<string, unknown>)[k] = !!v;
        else if (k === "drawMode") {
          if (["person", "group", "none"].includes(String(v))) {
            if (doc.draw && v !== s.drawMode) throw new GameError("Clear the draw before changing the draw mode.");
            next.drawMode = v as Settings["drawMode"];
          }
        } else if (k === "tokenMode") {
          if (["fixed", "earned", "both"].includes(String(v))) next.tokenMode = v as Settings["tokenMode"];
        } else if (k === "partyDate") next.partyDate = str(v, 40) || undefined;
        else (next as unknown as Record<string, unknown>)[k] = str(v, 40) || cur;
      }
      doc.settings = next;
      if (input.name !== undefined) doc.name = str(input.name, 60) || doc.name;
      return;
    }
    case "setScene": {
      requireAdmin(actor);
      const sc = String(input.scene);
      if (!["lobby", "auction", "leaderboard", "reveal", "wishes"].includes(sc)) throw new GameError("Unknown screen.");
      doc.tvScene = sc as EventDoc["tvScene"];
      if (sc === "reveal" && doc.draw && doc.draw.revealIndex === undefined) doc.draw.revealIndex = -1;
      return;
    }
    case "revealNext": {
      requireAdmin(actor);
      if (!doc.draw || s.drawMode !== "person") throw new GameError("The reveal show needs a person draw.");
      const n = Object.keys(doc.draw.assignments).length;
      doc.draw.revealIndex = Math.min(n - 1, (doc.draw.revealIndex ?? -1) + 1);
      doc.tvScene = "reveal";
      return;
    }
    case "revealReset": {
      requireAdmin(actor);
      if (doc.draw) doc.draw.revealIndex = -1;
      return;
    }

    // ------------------------------------------------------------ host: people & groups
    case "addPerson": {
      requireAdmin(actor);
      const names = String(input.names ?? input.name ?? "")
        .split(/[\n,]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (!names.length) throw new GameError("Type at least one name.");
      const added: Participant[] = [];
      for (const n of names) added.push(addParticipant(doc, n, input.groupId as ID | undefined, now));
      return { added: added.map((p) => p.id) };
    }
    case "editPerson": {
      requireAdmin(actor);
      const p = mustP(doc, String(input.id));
      if (input.name !== undefined) {
        const name = str(input.name, 40);
        if (name && doc.participants.some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) throw new GameError("That name is taken.");
        if (name) p.name = name;
      }
      if (input.groupId !== undefined) {
        if (doc.draw && !doc.draw.expected && s.drawMode === "group") throw new GameError("Clear the draw before moving people between groups.");
        const gid = String(input.groupId);
        p.groupId = doc.groups.some((g) => g.id === gid) ? gid : undefined;
      }
      if (input.emoji && EMOJIS.includes(String(input.emoji))) p.emoji = String(input.emoji);
      return;
    }
    case "resetPin": {
      requireAdmin(actor);
      mustP(doc, String(input.id)).pinHash = undefined;
      return;
    }
    case "removePerson": {
      requireAdmin(actor);
      const p = mustP(doc, String(input.id));
      if (p.isHost) throw new GameError("You can't remove the host.");
      if (doc.draw && s.drawMode !== "group") throw new GameError("Clear the draw before removing someone.");
      ensureSetup(doc, "the guest list");
      if (doc.draw) {
        delete doc.draw.assignments[p.id];
        doc.draw.seenBy = doc.draw.seenBy.filter((x) => x !== p.id);
      }
      doc.participants = doc.participants.filter((x) => x.id !== p.id);
      doc.gifts = doc.gifts.filter((g) => g.broughtBy !== p.id);
      doc.ledger = doc.ledger.filter((e) => e.pid !== p.id);
      doc.rules.exclusions = doc.rules.exclusions.filter((x) => x.a !== p.id && x.b !== p.id);
      doc.rules.forced = doc.rules.forced.filter((x) => x.giver !== p.id && x.recipient !== p.id);
      for (const q of doc.participants) for (const w of q.wishlist) if (w.reservedBy === p.id) w.reservedBy = undefined;
      return;
    }
    case "addGroup": {
      requireAdmin(actor);
      if (doc.draw) throw new GameError("Clear the draw before changing groups.");
      const name = str(input.name, 30);
      if (!name) throw new GameError("Name the group.");
      doc.groups.push({ id: newId("g_"), name, label: str(input.label, 40) || `someone from ${name}`, emoji: str(input.emoji, 8) || "⭐" });
      return;
    }
    case "editGroup": {
      requireAdmin(actor);
      const g = doc.groups.find((x) => x.id === input.id);
      if (!g) throw new GameError("Group not found.", 404);
      g.name = str(input.name, 30) || g.name;
      g.label = str(input.label, 40) || g.label;
      g.emoji = str(input.emoji, 8) || g.emoji;
      return;
    }
    case "removeGroup": {
      requireAdmin(actor);
      if (doc.draw) throw new GameError("Clear the draw before changing groups.");
      doc.groups = doc.groups.filter((x) => x.id !== input.id);
      for (const p of doc.participants) if (p.groupId === input.id) p.groupId = undefined;
      for (const g of doc.gifts) if (g.forGroupId === input.id) g.forGroupId = undefined;
      return;
    }

    // ------------------------------------------------------------ host: rules & draw
    case "addExclusion": {
      requireAdmin(actor);
      const a = mustP(doc, String(input.a)).id;
      const b = mustP(doc, String(input.b)).id;
      if (a === b) throw new GameError("Pick two different people.");
      doc.rules.exclusions = doc.rules.exclusions.filter((x) => !(x.a === a && x.b === b));
      doc.rules.exclusions.push({ a, b, twoWay: input.twoWay !== false });
      return;
    }
    case "removeExclusion": {
      requireAdmin(actor);
      doc.rules.exclusions = doc.rules.exclusions.filter((x) => !(x.a === input.a && x.b === input.b));
      return;
    }
    case "addForced": {
      requireAdmin(actor);
      const giver = mustP(doc, String(input.giver)).id;
      const recipient = String(input.recipient);
      const isGroup = doc.groups.some((g) => g.id === recipient);
      if (!isGroup) mustP(doc, recipient);
      if (giver === recipient) throw new GameError("Nobody can draw themselves.");
      if (!isGroup && doc.rules.forced.some((f) => f.recipient === recipient && f.giver !== giver)) throw new GameError("Someone is already forced to draw that person.");
      doc.rules.forced = doc.rules.forced.filter((f) => f.giver !== giver);
      doc.rules.forced.push({ giver, recipient });
      return;
    }
    case "removeForced": {
      requireAdmin(actor);
      doc.rules.forced = doc.rules.forced.filter((f) => f.giver !== input.giver);
      return;
    }
    case "runDraw": {
      requireAdmin(actor);
      runDraw(doc, now);
      return;
    }
    case "openSelfDraw": {
      requireAdmin(actor);
      const raw = (input.expected ?? {}) as Record<string, unknown>;
      openSelfDraw(doc, Object.fromEntries(doc.groups.map((g) => [g.id, clampInt(raw[g.id], 0, 200, 0)])), now);
      return;
    }
    case "clearDraw": {
      requireAdmin(actor);
      ensureSetup(doc, "the draw");
      doc.draw = undefined;
      doc.messages = [];
      for (const g of doc.gifts) {
        g.forGroupId = s.drawMode === "none" ? g.forGroupId : undefined;
        g.forPersonId = undefined;
      }
      pushFeed(doc, "The host cleared the draw. A new one is coming.", "🔄", now);
      return;
    }
    case "swapDraw": {
      requireAdmin(actor);
      ensureSetup(doc, "the draw");
      if (!doc.draw) throw new GameError("Draw first.");
      const a = String(input.a), b = String(input.b);
      const ra = doc.draw.assignments[a], rb = doc.draw.assignments[b];
      if (!ra || !rb) throw new GameError("Pick two people who drew.");
      if (s.drawMode === "person" && (rb === a || ra === b)) throw new GameError("That swap would make someone draw themselves.");
      doc.draw.assignments[a] = rb;
      doc.draw.assignments[b] = ra;
      doc.draw.seenBy = doc.draw.seenBy.filter((x) => x !== a && x !== b);
      for (const g of doc.gifts) applyDrawToGift(doc, g);
      return;
    }

    // ------------------------------------------------------------ host: tokens & games
    case "award": {
      requireAdmin(actor);
      const pids = (Array.isArray(input.pids) ? input.pids : [input.pid]).map(String);
      const amount = clampInt(input.amount, -100_000, 100_000, 0);
      if (!amount) throw new GameError("Pick an amount.");
      const reason = str(input.reason, 80) || (amount > 0 ? "Bonus" : "Adjustment");
      for (const pid of pids) {
        mustP(doc, pid);
        addLedger(doc, pid, amount, reason, amount > 0 ? "bonus" : "adjust", now);
      }
      if (pids.length === doc.participants.length && amount > 0) pushFeed(doc, `Everyone got +${amount} ${s.tokenName}: ${reason}`, "🪙", now);
      else if (amount > 0) pushFeed(doc, `${pids.map((p) => findP(doc, p)?.name).join(", ")} got +${amount} ${s.tokenName}: ${reason}`, "🪙", now);
      return;
    }
    case "awardGame": {
      requireAdmin(actor);
      const game = doc.games.find((g) => g.id === input.gameId);
      if (!game) throw new GameError("Game not found.", 404);
      const placings = (Array.isArray(input.placings) ? input.placings : []).map(String).filter(Boolean);
      if (!placings.length) throw new GameError("Pick the winners.");
      const parts: string[] = [];
      placings.forEach((pid, i) => {
        const amt = game.prizes[i] ?? 0;
        const p = mustP(doc, pid);
        if (amt > 0) {
          addLedger(doc, pid, amt, `${game.name}: ${["1st", "2nd", "3rd", "4th", "5th"][i] ?? `#${i + 1}`} place`, "game", now);
          parts.push(`${p.name} +${amt}`);
        }
      });
      pushFeed(doc, `${game.emoji} ${game.name} results: ${parts.join(", ")}`, "🏆", now);
      return;
    }
    case "saveGame": {
      requireAdmin(actor);
      const prizes = (Array.isArray(input.prizes) ? input.prizes : String(input.prizes ?? "").split(/[ ,]+/))
        .map((x) => clampInt(x, 0, 100_000, 0))
        .filter((x) => x > 0)
        .slice(0, 5);
      const name = str(input.name, 40);
      if (!name) throw new GameError("Name the game.");
      if (!prizes.length) throw new GameError("Set at least one prize.");
      const existing = doc.games.find((g) => g.id === input.id);
      if (existing) Object.assign(existing, { name, prizes, emoji: str(input.emoji, 8) || existing.emoji });
      else doc.games.push({ id: newId("gm_"), name, prizes, emoji: str(input.emoji, 8) || "🎲", createdAt: now });
      return;
    }
    case "removeGame": {
      requireAdmin(actor);
      doc.games = doc.games.filter((g) => g.id !== input.id);
      return;
    }

    // ------------------------------------------------------------ host: auction
    case "setOrder": {
      requireAdmin(actor);
      ensureSetup(doc, "the lot order");
      if (input.shuffle) doc.auction.order = shuffle(doc.gifts.map((g) => g.id));
      else if (Array.isArray(input.order)) {
        const ids = input.order.map(String).filter((id) => doc.gifts.some((g) => g.id === id));
        for (const g of doc.gifts) if (!ids.includes(g.id)) ids.push(g.id);
        doc.auction.order = ids;
      }
      return;
    }
    case "startAuction":
      requireAdmin(actor);
      if (doc.auction.status === "setup" && !input.anyway) {
        const shortage = doc.gifts.length ? giftShortage(doc) : undefined;
        if (shortage) throw new GameError(shortage, 409);
      }
      startAuction(doc, now);
      return;
    case "pauseAuction":
      requireAdmin(actor);
      pauseAuction(doc, str(input.note, 80), now);
      return;
    case "resumeAuction":
      requireAdmin(actor);
      resumeAuction(doc, now);
      return;
    case "nextLot":
      requireAdmin(actor);
      nextLotNow(doc, now);
      return;
    case "skipLot":
      requireAdmin(actor);
      skipLot(doc, now);
      return;
    case "sellNow":
      requireAdmin(actor);
      sellNow(doc, now);
      return;
    case "undoBid":
      requireAdmin(actor);
      undoLastBid(doc, now);
      return;
    case "resetAuction":
      requireAdmin(actor);
      resetAuction(doc, now);
      return;
    case "seedDemo": {
      // fills an empty event with sample guests and gifts so the host can rehearse
      requireAdmin(actor);
      ensureSetup(doc, "the event");
      seedDemo(doc, now);
      return;
    }
    default:
      throw new GameError(`Unknown action: ${String(input.type)}`);
  }
}

const DEMO_PEOPLE: [string, number][] = [
  ["Mina", 0], ["Sara", 1], ["Youssef", 0], ["Nour", 1], ["Kirollos", 0], ["Marina", 1], ["Bishoy", 0], ["Mariam", 1],
];
const DEMO_GIFTS = [
  { title: "Scented candle set", hints: ["It smells good", "You light it", "Comes in three"], wrapping: "Gold paper, red bow" },
  { title: "Bluetooth mini speaker", hints: ["It makes noise", "Fits in your pocket", "Needs charging"], wrapping: "Small square box" },
  { title: "Fuzzy socks", hints: ["Keeps you warm", "You wear it", "Comes in a pair"], wrapping: "Soft and squishy" },
  { title: "Mug with a funny quote", hints: ["Morning essential", "Breakable!", "It talks back"], wrapping: "Box with snowmen" },
  { title: "Phone stand", hints: ["For your desk", "Hands-free", "Adjustable"], wrapping: "Flat brown box" },
  { title: "Chocolate tower", hints: ["You can eat it", "Sweet", "Stacked"], wrapping: "Tall gift bag" },
  { title: "Mini plant", hints: ["It's alive", "Needs water", "Green"], wrapping: "Pot-shaped bag" },
  { title: "Puzzle (500 pieces)", hints: ["Takes hours", "Pieces", "A picture"], wrapping: "Rattling box" },
];

function seedDemo(doc: EventDoc, now: number) {
  const guys = doc.groups[0]?.id;
  const girls = doc.groups[1]?.id ?? guys;
  const host = doc.participants.find((p) => p.isHost);
  if (host && !host.groupId) host.groupId = guys;
  for (const [n, gi] of DEMO_PEOPLE) {
    if (doc.participants.some((p) => p.name === n)) continue;
    const p = addParticipant(doc, n, gi === 0 ? guys : girls, now);
    p.wishlist.push({ id: newId("w_"), title: "Something cozy", createdAt: now });
  }
  doc.participants.forEach((p, i) => {
    if (doc.gifts.some((g) => g.broughtBy === p.id)) return;
    const d = DEMO_GIFTS[i % DEMO_GIFTS.length];
    doc.gifts.push({ id: newId("gf_"), number: 0, broughtBy: p.id, title: d.title, hints: d.hints, wrapping: d.wrapping, status: "waiting", createdAt: now });
  });
  renumberGifts(doc);
  for (const g of doc.gifts) applyDrawToGift(doc, g);
  pushFeed(doc, `Demo guests and gifts added for a rehearsal`, "🧪", now);
}

export { balance };
