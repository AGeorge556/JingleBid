// Pure game logic: no I/O. Every function here takes the event document and
// mutates it in place (inside a store transaction) or reads from it.
import type { EventDoc, Gift, ID, Lot, Participant, Settings, Group } from "./types";
import { newId, newKey, newJoinCode, shuffle, EMOJIS, COLORS, pick } from "./util";

export class GameError extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

export const DEFAULT_SETTINGS: Settings = {
  budget: 500,
  currency: "EGP",
  drawMode: "group",
  wishlistsPublic: true,
  showDrawToHost: false,
  tokenMode: "both",
  startTokens: 100,
  tokenName: "Jingle Coins",
  openingSecs: 20,
  stepSecs: 4,
  revealSecs: 10,
  minIncrement: 5,
  startingBid: 5,
  oneWinPerPerson: true,
  groupLock: true,
  noOwnGift: true,
  autoAdvance: true,
  hintEverySecs: 8,
  voice: true,
  sounds: true,
};

export const DEFAULT_GROUPS: Omit<Group, "id">[] = [
  { name: "Guys", label: "a guy", emoji: "🧔" },
  { name: "Girls", label: "a girl", emoji: "👩" },
];

export function createEvent(name: string, hostName: string, now = Date.now()): { doc: EventDoc; host: Participant } {
  const doc: EventDoc = {
    id: newId("ev_"),
    code: newJoinCode(),
    name: name || "Christmas Gathering",
    adminKey: newKey(),
    createdAt: now,
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    groups: DEFAULT_GROUPS.map((g) => ({ ...g, id: newId("g_") })),
    participants: [],
    rules: { exclusions: [], forced: [] },
    gifts: [],
    auction: { status: "setup", order: [], history: [] },
    ledger: [],
    games: [
      { id: newId("gm_"), name: "Christmas trivia", emoji: "🧠", prizes: [50, 30, 20], createdAt: now },
      { id: newId("gm_"), name: "Charades", emoji: "🎭", prizes: [40, 20], createdAt: now },
      { id: newId("gm_"), name: "Ugly sweater", emoji: "🧶", prizes: [30], createdAt: now },
    ],
    messages: [],
    feed: [],
    tvScene: "lobby",
  };
  const host = addParticipant(doc, hostName || "Host", undefined, now);
  host.isHost = true;
  pushFeed(doc, `${host.name} created ${doc.name}`, "🎄", now);
  return { doc, host };
}

export function pushFeed(doc: EventDoc, text: string, emoji: string, now = Date.now()) {
  doc.feed.push({ id: newId("f_"), text, emoji, at: now });
  if (doc.feed.length > 80) doc.feed.splice(0, doc.feed.length - 80);
}

export function findP(doc: EventDoc, pid: ID | undefined): Participant | undefined {
  return pid ? doc.participants.find((p) => p.id === pid) : undefined;
}

export function mustP(doc: EventDoc, pid: ID): Participant {
  const p = findP(doc, pid);
  if (!p) throw new GameError("That person isn't in this event.", 404);
  return p;
}

export function addParticipant(doc: EventDoc, name: string, groupId?: ID, now = Date.now()): Participant {
  const clean = name.trim().slice(0, 40);
  if (!clean) throw new GameError("Please type a name.");
  if (doc.participants.some((p) => p.name.toLowerCase() === clean.toLowerCase()))
    throw new GameError(`Someone called ${clean} already joined. Sign in instead, or add your last initial.`);
  if (doc.participants.length >= 200) throw new GameError("This event is full (200 people).");
  const usedEmoji = new Set(doc.participants.map((p) => p.emoji));
  const free = EMOJIS.filter((e) => !usedEmoji.has(e));
  const p: Participant = {
    id: newId("p_"),
    name: clean,
    emoji: free.length ? pick(free) : pick(EMOJIS),
    color: COLORS[doc.participants.length % COLORS.length],
    groupId: groupId && doc.groups.some((g) => g.id === groupId) ? groupId : undefined,
    key: newKey(),
    joinedAt: now,
    wishlist: [],
    profile: {},
  };
  doc.participants.push(p);
  return p;
}

// ---------------------------------------------------------------- tokens

export function balance(doc: EventDoc, pid: ID): number {
  let b = doc.settings.tokenMode === "earned" ? 0 : doc.settings.startTokens;
  for (const e of doc.ledger) if (e.pid === pid) b += e.amount;
  return b;
}

export function addLedger(doc: EventDoc, pid: ID, amount: number, reason: string, kind: EventDoc["ledger"][number]["kind"], now = Date.now()) {
  doc.ledger.push({ id: newId("l_"), pid, amount, reason, kind, at: now });
}

// ---------------------------------------------------------------- draw

export interface DrawProblem {
  ok: boolean;
  message?: string;
}

function personCandidates(doc: EventDoc, giver: Participant, people: Participant[]): ID[] {
  const forced = doc.rules.forced.find((f) => f.giver === giver.id);
  if (forced) return people.some((p) => p.id === forced.recipient) ? [forced.recipient] : [];
  return people
    .filter((r) => r.id !== giver.id)
    .filter(
      (r) =>
        !doc.rules.exclusions.some(
          (x) => (x.a === giver.id && x.b === r.id) || (x.twoWay && x.b === giver.id && x.a === r.id),
        ),
    )
    .filter((r) => !doc.rules.forced.some((f) => f.recipient === r.id && f.giver !== giver.id))
    .map((r) => r.id);
}

/** Classic draw: a random derangement that respects exclusions and forced pairs. */
export function drawPeople(doc: EventDoc, rnd = Math.random): Record<ID, ID> {
  const people = doc.participants;
  if (people.length < 3) throw new GameError("You need at least 3 people for a draw.");
  const cands = new Map(people.map((g) => [g.id, personCandidates(doc, g, people)]));
  for (const g of people)
    if (!cands.get(g.id)!.length) throw new GameError(`${g.name} has nobody they're allowed to draw. Loosen the rules for them.`);
  // most-constrained givers first, random order among equals
  const givers = shuffle(people, rnd).sort((a, b) => cands.get(a.id)!.length - cands.get(b.id)!.length);
  const taken = new Set<ID>();
  const result: Record<ID, ID> = {};
  let steps = 0;
  const solve = (i: number): boolean => {
    if (++steps > 200000) return false;
    if (i === givers.length) return true;
    const g = givers[i];
    for (const r of shuffle(cands.get(g.id)!, rnd)) {
      if (taken.has(r)) continue;
      taken.add(r);
      result[g.id] = r;
      if (solve(i + 1)) return true;
      taken.delete(r);
      delete result[g.id];
    }
    return false;
  };
  if (!solve(0)) throw new GameError("No draw fits these rules. Remove an exclusion or a forced pair and try again.");
  return result;
}

/** Blind twist: everyone draws a group label. Each group receives exactly as many gifts as it has members. */
export function drawGroups(doc: EventDoc, rnd = Math.random): Record<ID, ID> {
  const people = doc.participants;
  if (people.length < 2) throw new GameError("You need at least 2 people for a group draw.");
  const unassigned = people.filter((p) => !p.groupId || !doc.groups.some((g) => g.id === p.groupId));
  if (unassigned.length)
    throw new GameError(`Put everyone in a group first. Missing: ${unassigned.map((p) => p.name).join(", ")}.`);
  const slots: ID[] = [];
  for (const g of doc.groups) {
    const n = people.filter((p) => p.groupId === g.id).length;
    for (let i = 0; i < n; i++) slots.push(g.id);
  }
  const size = (gid: ID) => people.filter((p) => p.groupId === gid).length;
  const allowed = (p: Participant, gid: ID) => {
    const forced = doc.rules.forced.find((f) => f.giver === p.id);
    if (forced) {
      const target = doc.groups.some((g) => g.id === forced.recipient) ? forced.recipient : findP(doc, forced.recipient)?.groupId;
      if (target) return gid === target;
    }
    // a one-person group can't be drawn by its only member (they'd end up with their own gift)
    if (size(gid) === 1 && p.groupId === gid) return false;
    return true;
  };
  for (let attempt = 0; attempt < 500; attempt++) {
    const s = shuffle(slots, rnd);
    const givers = shuffle(people, rnd);
    const result: Record<ID, ID> = {};
    const pool = s.slice();
    let ok = true;
    for (const g of givers) {
      const idx = pool.findIndex((gid) => allowed(g, gid));
      if (idx < 0) {
        ok = false;
        break;
      }
      result[g.id] = pool[idx];
      pool.splice(idx, 1);
    }
    if (ok) return result;
  }
  throw new GameError("No group draw fits these rules. Check forced pairs and one-person groups.");
}

export function runDraw(doc: EventDoc, now = Date.now()) {
  if (doc.settings.drawMode === "none") throw new GameError("The draw is turned off in Settings (no-draw mode).");
  if (doc.auction.status !== "setup") throw new GameError("The auction already started, so the draw is locked.");
  const assignments = doc.settings.drawMode === "person" ? drawPeople(doc) : drawGroups(doc);
  doc.draw = { at: now, assignments, seenBy: [], revealed: false };
  // keep registered gifts in sync with what each person drew
  for (const gift of doc.gifts) applyDrawToGift(doc, gift);
  pushFeed(doc, `Names are drawn! Open the app to see who you got.`, "🎲", now);
}

/** Group draw: how many labels of each group are still to be dealt, so gifts end up matching guests. */
export function labelsLeft(doc: EventDoc): Map<ID, number> {
  const dealt = Object.values(doc.draw?.assignments ?? {});
  return new Map(
    doc.groups.map((g) => {
      const members = doc.participants.filter((p) => p.groupId === g.id).length;
      const wanted = Math.max(members, doc.draw?.expected?.[g.id] ?? 0);
      return [g.id, Math.max(0, wanted - dealt.filter((id) => id === g.id).length)];
    }),
  );
}

/** Opens a draw where each guest draws their own label. Calling it again corrects the expected numbers. */
export function openSelfDraw(doc: EventDoc, expected: Record<ID, number>, now = Date.now()) {
  if (doc.settings.drawMode !== "group") throw new GameError("Only the blind group draw can be opened this way.");
  if (doc.auction.status !== "setup") throw new GameError("The auction already started, so the draw is locked.");
  if (doc.draw && !doc.draw.expected) throw new GameError("The names are already drawn. Clear the draw first.");
  if (Object.values(expected).reduce((a, b) => a + b, 0) < 2) throw new GameError("Type how many people you expect in each group.");
  if (doc.draw) {
    doc.draw.expected = expected;
    return;
  }
  doc.draw = { at: now, assignments: {}, seenBy: [], revealed: false, expected };
  pushFeed(doc, "The draw is open! Tap the gift box to see who you're buying for.", "🎲", now);
}

/** One guest draws their own label. Also covers people who join after a normal group draw. */
export function drawLabel(doc: EventDoc, pid: ID, rnd = Math.random) {
  const p = mustP(doc, pid);
  if (doc.settings.drawMode !== "group" || !doc.draw) throw new GameError("The draw isn't open yet.");
  if (doc.auction.status !== "setup") throw new GameError("The auction already started, so the draw is locked.");
  if (doc.draw.assignments[pid]) throw new GameError("You already drew.");
  if (!doc.groups.some((g) => g.id === p.groupId)) throw new GameError("Pick your group first, under About you.");
  const forced = doc.rules.forced.find((f) => f.giver === pid)?.recipient;
  const forcedGroup = doc.groups.find((g) => g.id === forced)?.id ?? findP(doc, forced)?.groupId;
  const bag = [...labelsLeft(doc)].flatMap(([id, n]) => Array<ID>(n).fill(id));
  // the bag is only empty when forced pairs or removed guests used up the labels
  doc.draw.assignments[pid] = forcedGroup ?? bag[Math.floor(rnd() * bag.length)] ?? p.groupId!;
  doc.draw.seenBy.push(pid);
  for (const gift of doc.gifts) if (gift.broughtBy === pid) applyDrawToGift(doc, gift);
}

export function applyDrawToGift(doc: EventDoc, gift: Gift) {
  const a = doc.draw?.assignments[gift.broughtBy];
  if (!a) return;
  if (doc.settings.drawMode === "group") gift.forGroupId = a;
  if (doc.settings.drawMode === "person") gift.forPersonId = a;
}

export function checkDrawFeasible(doc: EventDoc): DrawProblem {
  try {
    if (doc.settings.drawMode === "person") drawPeople(doc);
    else if (doc.settings.drawMode === "group") drawGroups(doc);
    return { ok: true };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

// ---------------------------------------------------------------- auction: eligibility and matching

function giftFitsPerson(doc: EventDoc, gift: Gift, p: Participant): boolean {
  const s = doc.settings;
  if (s.noOwnGift && gift.broughtBy === p.id) return false;
  if (s.drawMode === "group" && s.groupLock && gift.forGroupId && p.groupId !== gift.forGroupId) return false;
  return true;
}

function winnersSet(doc: EventDoc): Set<ID> {
  return new Set(doc.gifts.filter((g) => g.winnerId).map((g) => g.winnerId!));
}

/** Maximum bipartite matching (Kuhn). People and gifts are small (< 200). */
function maxMatching(doc: EventDoc, people: Participant[], gifts: Gift[]): { size: number; match: Map<ID, ID> } {
  const giftOwner = new Map<ID, ID>(); // giftId -> pid
  const adj = new Map<ID, Gift[]>(people.map((p) => [p.id, gifts.filter((g) => giftFitsPerson(doc, g, p))]));
  const tryP = (pid: ID, seen: Set<ID>): boolean => {
    for (const g of adj.get(pid)!) {
      if (seen.has(g.id)) continue;
      seen.add(g.id);
      const cur = giftOwner.get(g.id);
      if (!cur || tryP(cur, seen)) {
        giftOwner.set(g.id, pid);
        return true;
      }
    }
    return false;
  };
  let size = 0;
  for (const p of people) if (tryP(p.id, new Set())) size++;
  const match = new Map<ID, ID>();
  for (const [gid, pid] of giftOwner) match.set(pid, gid);
  return { size, match };
}

function openGifts(doc: EventDoc): Gift[] {
  return doc.gifts.filter((g) => !g.winnerId);
}

function giftlessPeople(doc: EventDoc): Participant[] {
  const w = winnersSet(doc);
  return doc.participants.filter((p) => !w.has(p.id));
}

/** Why someone would go home without a gift if the auction started now. undefined = there's a gift for everyone. */
export function giftShortage(doc: EventDoc): string | undefined {
  const people = giftlessPeople(doc);
  const short = people.length - maxMatching(doc, people, openGifts(doc)).size;
  if (!short) return undefined;
  const lines = [`${short} ${short === 1 ? "person" : "people"} would go home without a gift.`];
  const missing = people.filter((p) => !doc.gifts.some((g) => g.broughtBy === p.id)).map((p) => p.name);
  if (missing.length) lines.push(`No gift registered by: ${missing.join(", ")}.`);
  if (doc.settings.drawMode === "group" && doc.settings.groupLock) {
    for (const g of doc.groups) {
      const members = people.filter((p) => p.groupId === g.id).length;
      const gifts = openGifts(doc).filter((x) => x.forGroupId === g.id).length;
      if (gifts < members) lines.push(`Gifts for ${g.name}: ${gifts} of ${members}.`);
    }
  }
  return lines.join("\n");
}

export type BidBlock =
  | "won"
  | "own"
  | "group"
  | "saving"
  | "nolot"
  | "closed"
  | "broke";

export const BLOCK_TEXT: Record<BidBlock, string> = {
  won: "You already won a gift. Cheer the others on!",
  own: "This is the gift you brought.",
  group: "This lot is for another group.",
  saving: "If you won this, someone would go home without a gift, so you can't bid on it.",
  nolot: "No lot is open right now.",
  closed: "Bidding on this lot is closed.",
  broke: "Not enough coins for the next bid.",
};

/** Why can't this person bid on this gift? undefined = they can. */
export function bidBlock(doc: EventDoc, gift: Gift, p: Participant): BidBlock | undefined {
  const s = doc.settings;
  if (s.oneWinPerPerson && winnersSet(doc).has(p.id)) return "won";
  if (s.noOwnGift && gift.broughtBy === p.id) return "own";
  if (s.drawMode === "group" && s.groupLock && gift.forGroupId && p.groupId !== gift.forGroupId) return "group";
  if (s.oneWinPerPerson) {
    const people = giftlessPeople(doc);
    const gifts = openGifts(doc);
    const before = maxMatching(doc, people, gifts).size;
    const after = maxMatching(
      doc,
      people.filter((x) => x.id !== p.id),
      gifts.filter((g) => g.id !== gift.id),
    ).size;
    if (after + 1 < before) return "saving";
  }
  return undefined;
}

// ---------------------------------------------------------------- auction: trading

const TRADE_MS = 30_000;

/** After this trade, can the owner still win another gift, without anyone else losing their chance? */
function ownerCanWinAgain(doc: EventDoc, owner: Participant, taker: Participant): boolean {
  const gifts = openGifts(doc);
  const next = gifts.filter((g) => g.status === "waiting" && giftFitsPerson(doc, g, owner));
  if (!next.length) return false;
  const giftless = giftlessPeople(doc);
  const others = giftless.filter((p) => p.id !== taker.id);
  const goal = Math.max(maxMatching(doc, giftless, gifts).size, maxMatching(doc, [...others, owner], gifts).size);
  return next.some((g) => maxMatching(doc, others, gifts.filter((x) => x.id !== g.id)).size + 1 >= goal);
}

/** Why can't this person take this gift from its owner? undefined = they can. */
export function tradeBlock(doc: EventDoc, gift: Gift, taker: Participant): string | undefined {
  const owner = findP(doc, gift.winnerId);
  if (!doc.settings.oneWinPerPerson || gift.status !== "sold" || !owner) return "This gift can't be traded.";
  if (winnersSet(doc).has(taker.id)) return "You already have a gift.";
  if (doc.settings.noOwnGift && gift.broughtBy === taker.id) return BLOCK_TEXT.own;
  if (!giftFitsPerson(doc, gift, taker)) return BLOCK_TEXT.group;
  if (balance(doc, taker.id) < (gift.price ?? 0)) return `This one costs ${gift.price} ${doc.settings.tokenName}.`;
  if (!ownerCanWinAgain(doc, owner, taker)) return "Too few lots are left for this trade.";
  return undefined;
}

/** Is there anyone who could take this gift right now? */
export function canOffer(doc: EventDoc, gift: Gift): boolean {
  return doc.participants.some((p) => !tradeBlock(doc, gift, p));
}

export function tradeWindow(doc: EventDoc, lot: Lot): { opensAt: number; until: number } | undefined {
  return lot.settledAt && lot.tradeUntil ? { opensAt: lot.settledAt + doc.settings.revealSecs * 1000, until: lot.tradeUntil } : undefined;
}

function openTradeLot(doc: EventDoc, now: number): Lot {
  tick(doc, now);
  const lot = doc.auction.current;
  const times = lot && tradeWindow(doc, lot);
  if (doc.auction.status !== "running" || !times || now < times.opensAt || now >= times.until)
    throw new GameError("Trading is closed right now.");
  return lot;
}

/** The winner puts their gift up for trade, or takes the offer back. */
export function offerGift(doc: EventDoc, pid: ID, on: boolean, now = Date.now()) {
  const lot = openTradeLot(doc, now);
  const gift = doc.gifts.find((g) => g.winnerId === pid);
  if (!gift) throw new GameError("You don't have a gift to trade.");
  const others = (lot.offers ?? []).filter((id) => id !== gift.id);
  if (on && !canOffer(doc, gift)) throw new GameError("Nobody can take your gift any more, so it's yours to keep.");
  lot.offers = on ? [...others, gift.id] : others;
}

/** Someone without a gift takes an offered one, for what its owner paid. The owner gets those coins back and bids again. */
export function takeGift(doc: EventDoc, pid: ID, giftId: ID, now = Date.now()) {
  const lot = openTradeLot(doc, now);
  const taker = mustP(doc, pid);
  const gift = doc.gifts.find((g) => g.id === giftId);
  if (!gift || !lot.offers?.includes(gift.id)) throw new GameError("Too late, this gift isn't up for trade any more.");
  const block = tradeBlock(doc, gift, taker);
  if (block) throw new GameError(block);
  const owner = mustP(doc, gift.winnerId!);
  const price = gift.price ?? 0;
  addLedger(doc, owner.id, price, `Traded away lot #${gift.number}`, "refund", now);
  addLedger(doc, taker.id, -price, `Took lot #${gift.number} in a trade`, "purchase", now);
  gift.winnerId = taker.id;
  (lot.trades ??= []).push({ giftId: gift.id, from: owner.id, to: taker.id, price });
  // this trade may have used up the last chance for another one
  lot.offers = lot.offers.filter((id) => id !== gift.id && canOffer(doc, doc.gifts.find((g) => g.id === id)!));
  pushFeed(doc, `${taker.name} took lot #${gift.number} from ${owner.name} for ${price} ${doc.settings.tokenName}`, "🔁", now);
}

// ---------------------------------------------------------------- auction: timing

export type Phase = "open" | "once" | "twice" | "thrice" | "ended";
const PHASES: Phase[] = ["open", "once", "twice", "thrice"];

const AUCTION_MS = 45 * 60_000; // how long the whole auction may take, not counting pauses

export function lotTiming(doc: EventDoc, lot: Lot) {
  const s = doc.settings;
  const step = s.stepSecs * 1000;
  const last = lot.bids[lot.bids.length - 1];
  const opening = Math.max(0, s.openingSecs * 1000 - step);
  const naturalEnd = (last ? last.at : lot.startedAt + opening) + 4 * step;
  // every lot gets an equal share of the evening, and never less than a lot without bids takes
  const afterSale = s.revealSecs * 1000 + (s.oneWinPerPerson ? TRADE_MS : 0);
  const limit = Math.max(AUCTION_MS / doc.auction.order.length - afterSale, opening + 4 * step);
  const limitAt = lot.startedAt + limit;
  const endAt = Math.min(naturalEnd, limitAt);
  // counting back from the end lets "going once, twice, three times" finish on time when the limit cuts in
  return { base: endAt - 4 * step, step, endAt, limitAt };
}

export function lotPhase(doc: EventDoc, lot: Lot, now: number): Phase {
  if (lot.settledAt) return "ended";
  const { base, step, endAt } = lotTiming(doc, lot);
  if (now >= endAt) return "ended";
  const i = Math.max(0, Math.floor((now - base) / step));
  return PHASES[Math.min(i, 3)];
}

export function nextMinBid(doc: EventDoc, lot: Lot): number {
  const last = lot.bids[lot.bids.length - 1];
  return last ? last.amount + doc.settings.minIncrement : doc.settings.startingBid;
}

export function unlockedHints(doc: EventDoc, gift: Gift, lot: Lot | undefined, now: number): string[] {
  if (!lot || gift.status === "sold" || gift.status === "assigned") return gift.hints;
  const every = Math.max(1, doc.settings.hintEverySecs) * 1000;
  const n = 1 + Math.floor(Math.max(0, now - lot.startedAt) / every);
  return gift.hints.slice(0, n);
}

// ---------------------------------------------------------------- auction: state machine

export function startAuction(doc: EventDoc, now = Date.now()) {
  if (doc.auction.status !== "setup") throw new GameError("The auction already started.");
  const gifts = doc.gifts.filter((g) => !g.winnerId);
  if (gifts.length === 0) throw new GameError("No gifts are registered yet.");
  // Keep the host's custom order; add anything missing in a random order.
  const known = new Set(doc.auction.order);
  const order = doc.auction.order.filter((id) => gifts.some((g) => g.id === id));
  for (const g of shuffle(gifts.filter((g) => !known.has(g.id)))) order.push(g.id);
  doc.auction = { status: "running", order, history: [] };
  doc.tvScene = "auction";
  pushFeed(doc, "The auction has started!", "🔨", now);
  tick(doc, now);
}

function startLot(doc: EventDoc, giftId: ID, at: number) {
  const gift = doc.gifts.find((g) => g.id === giftId)!;
  gift.status = "live";
  doc.auction.current = { giftId, startedAt: at, bids: [] };
}

function nextWaitingGift(doc: EventDoc): Gift | undefined {
  for (const id of doc.auction.order) {
    const g = doc.gifts.find((x) => x.id === id);
    if (g && g.status === "waiting") return g;
  }
  return undefined;
}

function settleLot(doc: EventDoc, lot: Lot, at: number) {
  const gift = doc.gifts.find((g) => g.id === lot.giftId)!;
  // walk bids from the top; the highest bid whose bidder can still pay and is still eligible wins
  for (let i = lot.bids.length - 1; i >= 0; i--) {
    const b = lot.bids[i];
    const p = findP(doc, b.pid);
    if (!p) continue;
    if (balance(doc, p.id) < b.amount) continue;
    if (doc.settings.oneWinPerPerson && winnersSet(doc).has(p.id)) continue;
    gift.winnerId = p.id;
    gift.price = b.amount;
    gift.soldAt = at;
    gift.status = "sold";
    addLedger(doc, p.id, -b.amount, `Won lot #${gift.number}`, "purchase", at);
    lot.outcome = "sold";
    lot.settledAt = at;
    if (doc.gifts.some((g) => canOffer(doc, g))) lot.tradeUntil = at + doc.settings.revealSecs * 1000 + TRADE_MS;
    pushFeed(doc, `${p.name} won lot #${gift.number} for ${b.amount} ${doc.settings.tokenName}`, "🎉", at);
    return;
  }
  gift.status = "passed";
  lot.outcome = "passed";
  lot.settledAt = at;
  pushFeed(doc, `Nobody bid on lot #${gift.number}. Santa will place it at the end.`, "🎅", at);
}

/** Hand out leftover gifts so the most people possible leave with one. */
function runFinale(doc: EventDoc, at: number) {
  const people = shuffle(giftlessPeople(doc));
  const gifts = shuffle(openGifts(doc));
  const { match } = maxMatching(doc, people, gifts);
  for (const [pid, gid] of match) {
    const g = doc.gifts.find((x) => x.id === gid)!;
    g.winnerId = pid;
    g.price = 0;
    g.status = "assigned";
    g.soldAt = at;
    pushFeed(doc, `Santa's choice: lot #${g.number} goes to ${findP(doc, pid)?.name}`, "🎅", at);
  }
  doc.auction.status = "finale";
  doc.auction.finaleAt = at;
}

/**
 * Advance the auction to `now`. Idempotent: any request (TV, phone or host) can call it;
 * the result depends only on the stored state and the clock, so no moderator is needed.
 * Returns true if anything changed.
 */
export function tick(doc: EventDoc, now = Date.now()): boolean {
  const a = doc.auction;
  let changed = false;
  for (let guard = 0; guard < 500; guard++) {
    if (a.status === "finale") {
      if (a.finaleAt && now >= a.finaleAt + 4000) {
        a.status = "done";
        pushFeed(doc, "That's a wrap! Merry Christmas!", "🎄", now);
        changed = true;
      }
      return changed;
    }
    if (a.status !== "running") return changed;
    const lot = a.current;
    if (!lot) {
      const g = nextWaitingGift(doc);
      if (g) {
        startLot(doc, g.id, now);
        changed = true;
        continue;
      }
      runFinale(doc, now);
      changed = true;
      continue;
    }
    if (!lot.settledAt) {
      const { endAt } = lotTiming(doc, lot);
      if (now < endAt) return changed;
      settleLot(doc, lot, endAt);
      changed = true;
      continue;
    }
    // settled: move on after the reveal pause and the trade window
    const nextAt = lot.tradeUntil ?? lot.settledAt + doc.settings.revealSecs * 1000;
    if (!doc.settings.autoAdvance || now < nextAt) return changed;
    a.history.push(lot);
    a.current = undefined;
    const g = nextWaitingGift(doc);
    if (g) startLot(doc, g.id, nextAt);
    else runFinale(doc, nextAt);
    changed = true;
  }
  return changed;
}

export function nextLotNow(doc: EventDoc, now = Date.now()) {
  const a = doc.auction;
  if (a.status !== "running") throw new GameError("The auction isn't running.");
  const lot = a.current;
  if (lot && !lot.settledAt) throw new GameError("This lot is still open. Use Skip to pass it.");
  if (lot) {
    a.history.push(lot);
    a.current = undefined;
  }
  tick(doc, now);
}

export function skipLot(doc: EventDoc, now = Date.now()) {
  const lot = doc.auction.current;
  if (!lot || lot.settledAt) throw new GameError("No open lot to skip.");
  lot.bids = [];
  settleLot(doc, lot, now);
}

export function sellNow(doc: EventDoc, now = Date.now()) {
  const lot = doc.auction.current;
  if (!lot || lot.settledAt) throw new GameError("No open lot.");
  settleLot(doc, lot, now);
}

export function pauseAuction(doc: EventDoc, note: string, now = Date.now()) {
  if (doc.auction.status !== "running") throw new GameError("The auction isn't running.");
  tick(doc, now);
  doc.auction.status = "paused";
  doc.auction.pausedAt = now;
  doc.auction.pauseNote = note || "Intermission";
  pushFeed(doc, `Auction paused: ${doc.auction.pauseNote}`, "⏸️", now);
}

export function resumeAuction(doc: EventDoc, now = Date.now()) {
  const a = doc.auction;
  if (a.status !== "paused") throw new GameError("The auction isn't paused.");
  const shift = now - (a.pausedAt ?? now);
  if (a.current) {
    a.current.startedAt += shift;
    for (const b of a.current.bids) b.at += shift;
    if (a.current.settledAt) a.current.settledAt += shift;
    if (a.current.tradeUntil) a.current.tradeUntil += shift;
  }
  a.status = "running";
  a.pausedAt = undefined;
  a.pauseNote = undefined;
  doc.tvScene = "auction";
  pushFeed(doc, "We're back! Bidding resumes.", "▶️", now);
}

export function placeBid(doc: EventDoc, pid: ID, amount: number, now = Date.now()) {
  tick(doc, now);
  const a = doc.auction;
  if (a.status === "paused") throw new GameError("The auction is paused.");
  const lot = a.current;
  if (a.status !== "running" || !lot) throw new GameError(BLOCK_TEXT.nolot);
  if (lotPhase(doc, lot, now) === "ended") throw new GameError(BLOCK_TEXT.closed);
  const p = mustP(doc, pid);
  const gift = doc.gifts.find((g) => g.id === lot.giftId)!;
  const block = bidBlock(doc, gift, p);
  if (block) throw new GameError(BLOCK_TEXT[block]);
  const last = lot.bids[lot.bids.length - 1];
  if (last && last.pid === pid) throw new GameError("You're already the top bidder.");
  const min = nextMinBid(doc, lot);
  const amt = Math.floor(amount);
  if (!Number.isFinite(amt) || amt < min) throw new GameError(`The next bid has to be at least ${min}.`);
  if (amt > balance(doc, pid)) throw new GameError(`You only have ${balance(doc, pid)} ${doc.settings.tokenName}.`);
  // servers' clocks differ a little, and a bid must never bring the end of the lot forward
  lot.bids.push({ id: newId("b_"), pid, amount: amt, at: Math.max(now, last?.at ?? now) });
}

export function undoLastBid(doc: EventDoc, now = Date.now()) {
  const lot = doc.auction.current;
  if (!lot || lot.settledAt || !lot.bids.length) throw new GameError("There's no bid to undo.");
  lot.bids.pop();
  // give the room a fresh countdown, as far as the lot's time limit allows
  const last = lot.bids[lot.bids.length - 1];
  if (last) last.at = now;
  else lot.startedAt = now;
}

export function resetAuction(doc: EventDoc, now = Date.now()) {
  // undo every payment, trades included, and clear outcomes
  doc.ledger = doc.ledger.filter((e) => e.kind !== "purchase" && e.kind !== "refund");
  for (const g of doc.gifts) {
    g.status = "waiting";
    g.winnerId = undefined;
    g.price = undefined;
    g.soldAt = undefined;
  }
  doc.auction = { status: "setup", order: doc.auction.order, history: [] };
  doc.tvScene = "lobby";
  pushFeed(doc, "The auction was reset.", "↩️", now);
}

export function renumberGifts(doc: EventDoc) {
  // keep numbers stable, fill new gifts with the next free number
  const used = new Set(doc.gifts.map((g) => g.number).filter((n) => n > 0));
  let n = 1;
  for (const g of doc.gifts) {
    if (g.number > 0) continue;
    while (used.has(n)) n++;
    g.number = n;
    used.add(n);
  }
}
