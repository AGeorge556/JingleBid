// What each screen is allowed to see. Secrets (who drew whom, what is inside each
// gift, PINs, keys) never leave the server unless the viewer is entitled to them.
import type { EventDoc, Gift, ID, Participant, Settings, Group, FeedItem, Rules, Game, LedgerEntry, Profile, Trade } from "./types";
import { balance, bidBlock, type BidBlock, BLOCK_TEXT, canOffer, lotTiming, tradeBlock, tradeWindow, nextMinBid, unlockedHints, findP, checkDrawFeasible } from "./game";

export type Role = "tv" | "player" | "admin";

export interface PersonView {
  id: ID;
  name: string;
  emoji: string;
  color: string;
  groupId?: ID;
  isHost?: boolean;
  joined: boolean;
  hasWishlist: boolean;
  hasGift: boolean;
  hasPin: boolean;
  seenDraw: boolean;
  tokens: number;
  wonGiftNumber?: number;
}

export interface WishView {
  id: ID;
  title: string;
  url?: string;
  price?: string;
  note?: string;
  reserved?: "me" | "other";
}

export interface LotGiftView {
  id: ID;
  number: number;
  wrapping?: string;
  forGroupId?: ID;
  hints: string[];
  hintsTotal: number;
  broughtBy?: ID; // only after it's sold / assigned
  winnerId?: ID;
  price?: number;
  status: Gift["status"];
}

export interface LiveLotView {
  gift: LotGiftView;
  startedAt: number;
  base: number;
  step: number;
  endAt: number;
  limitAt: number; // the top bid wins at this moment, even if bids keep coming
  settledAt?: number;
  outcome?: "sold" | "passed";
  nextAt?: number;
  trade?: { opensAt: number; until: number; offers: { gift: LotGiftView; ownerId: ID }[]; trades: Trade[] };
  bids: { id: ID; pid: ID; amount: number; at: number }[];
  minBid: number;
  eligibleCount: number;
}

export interface MyGiftView {
  id: ID;
  number: number;
  title: string;
  description?: string;
  hints: string[];
  wrapping?: string;
  isGag?: boolean;
  forGroupId?: ID;
  forPersonId?: ID;
  status: Gift["status"];
  winnerId?: ID;
  price?: number;
}

export interface ThreadView {
  with: "giftee" | "santa";
  messages: { id: ID; mine: boolean; text: string; at: number }[];
}

export interface AdminExtras {
  adminKey: string;
  rules: Rules;
  games: Game[];
  ledger: LedgerEntry[];
  people: (PersonView & { key: string; lastSeenAt?: number; online: boolean })[]; // the server fills in online
  assignments?: Record<ID, ID>;
  drawHidden: boolean;
  labels?: { groupId: ID; members: number; dealt: number; expected?: number }[]; // group draw: do gifts match guests?
  gifts: (MyGiftView & { broughtBy: ID; hidden: boolean })[];
  feasibility: { ok: boolean; message?: string };
  storage: string;
}

export interface MeView {
  id: ID;
  name: string;
  emoji: string;
  color: string;
  groupId?: ID;
  isHost?: boolean;
  hasPin: boolean;
  tokens: number;
  profile: Profile;
  wishlist: WishView[];
  drew?: { kind: "person"; person: PersonView; wishlist: WishView[]; profile: Profile } | { kind: "group"; group: Group };
  seenDraw: boolean;
  gifts: MyGiftView[];
  threads: ThreadView[];
  canBid: boolean;
  bidBlock?: string;
  ledger: LedgerEntry[];
  won?: LotGiftView;
  trade?: { canOffer: boolean; offered: boolean; blocks: Record<ID, string> }; // blocks: offered gift -> why I can't take it
}

/** Sent instead of the view when the screen already has the latest one. */
export interface Unchanged {
  now: number;
  unchanged: true;
}

export interface EventView {
  now: number;
  version: number;
  stamp: string; // changes whenever anything in this view would look different, see viewStamp
  role: Role;
  code: string;
  name: string;
  settings: Settings;
  groups: Group[];
  people: PersonView[];
  drawDone: boolean;
  drawAt?: number;
  tvScene: EventDoc["tvScene"];
  auction: {
    status: EventDoc["auction"]["status"];
    pauseNote?: string;
    lot?: LiveLotView;
    total: number;
    done: number;
    sold: LotGiftView[]; // reveal list
    upcoming: { number: number; wrapping?: string; forGroupId?: ID }[];
  };
  wishlists?: Record<ID, WishView[]>; // when public
  reveal?: { index: number; pairs: { giver: ID; recipient: ID }[] };
  feed: FeedItem[];
  giftCount: number;
  me?: MeView;
  admin?: AdminExtras;
}

function wishView(items: Participant["wishlist"], viewer: ID | undefined, owner: ID): WishView[] {
  return items.map((w) => ({
    id: w.id,
    title: w.title,
    url: w.url,
    price: w.price,
    note: w.note,
    // a keyless viewer might be the owner peeking, so they learn nothing either
    reserved: !viewer || viewer === owner ? undefined : w.reservedBy ? (w.reservedBy === viewer ? "me" : "other") : undefined,
  }));
}

/** What a gift is never shows here, not even after the sale: the winner finds out by unwrapping it. */
function lotGiftView(doc: EventDoc, g: Gift, now: number, lotStartedAt?: number): LotGiftView {
  const revealed = g.status === "sold" || g.status === "assigned";
  const lot = doc.auction.current?.giftId === g.id ? doc.auction.current : lotStartedAt ? { giftId: g.id, startedAt: lotStartedAt, bids: [] } : undefined;
  const hints = g.status === "live" ? unlockedHints(doc, g, lot, now) : [];
  return {
    id: g.id,
    number: g.number,
    wrapping: g.wrapping,
    forGroupId: g.forGroupId,
    hints,
    hintsTotal: g.hints.length,
    broughtBy: revealed ? g.broughtBy : undefined,
    winnerId: g.winnerId,
    price: g.price,
    status: g.status,
  };
}

function myGiftView(g: Gift): MyGiftView {
  return {
    id: g.id,
    number: g.number,
    title: g.title,
    description: g.description,
    hints: g.hints,
    wrapping: g.wrapping,
    isGag: g.isGag,
    forGroupId: g.forGroupId,
    forPersonId: g.forPersonId,
    status: g.status,
    winnerId: g.winnerId,
    price: g.price,
  };
}

/** Between saves, only time can change a view: it unlocks the next hint. Screens work out the countdown themselves. */
export function viewStamp(doc: EventDoc, role: Role, pid: ID | undefined, now: number): string {
  const lot = doc.auction.current;
  const gift = lot && doc.gifts.find((g) => g.id === lot.giftId);
  return [doc.version, gift ? unlockedHints(doc, gift, lot, now).length : 0, role, pid ?? ""].join(".");
}

/** Who can't bid on the current lot, and why. */
function bidBlocks(doc: EventDoc): Map<ID, BidBlock> {
  const gift = doc.gifts.find((g) => g.id === doc.auction.current?.giftId);
  const blocks = new Map<ID, BidBlock>();
  if (!gift) return blocks;
  for (const p of doc.participants) {
    const block = bidBlock(doc, gift, p);
    if (block) blocks.set(p.id, block);
  }
  return blocks;
}

/** The slow parts of a view, the same for every screen: who can't bid, whose gift can be traded, and who can't take an offer. */
export function auctionFacts(doc: EventDoc) {
  const lot = doc.auction.current;
  const offers = (lot?.offers ?? []).map((id) => doc.gifts.find((g) => g.id === id)!);
  return {
    blocks: bidBlocks(doc),
    tradable: new Set(lot?.tradeUntil ? doc.gifts.filter((g) => canOffer(doc, g)).map((g) => g.id) : []),
    takeBlocks: new Map(offers.map((g) => [g.id, new Map(doc.participants.map((p) => [p.id, tradeBlock(doc, g, p)]))])),
  };
}

export function buildView(doc: EventDoc, role: Role, pid: ID | undefined, now = Date.now(), facts = auctionFacts(doc)): EventView {
  const { blocks, tradable, takeBlocks } = facts;
  const s = doc.settings;
  const winners = new Map(doc.gifts.filter((g) => g.winnerId).map((g) => [g.winnerId!, g.number]));
  const people: PersonView[] = doc.participants.map((p) => ({
    id: p.id,
    name: p.name,
    emoji: p.emoji,
    color: p.color,
    groupId: p.groupId,
    isHost: p.isHost,
    joined: !!p.lastSeenAt,
    hasWishlist: p.wishlist.length > 0,
    hasGift: doc.gifts.some((g) => g.broughtBy === p.id),
    hasPin: !!p.pinHash,
    seenDraw: !!doc.draw?.seenBy.includes(p.id),
    tokens: balance(doc, p.id),
    wonGiftNumber: winners.get(p.id),
  }));

  // ---- auction
  const a = doc.auction;
  let lot: LiveLotView | undefined;
  if (a.current) {
    const gift = doc.gifts.find((g) => g.id === a.current!.giftId)!;
    const t = lotTiming(doc, a.current);
    const tradeTimes = tradeWindow(doc, a.current);
    lot = {
      gift: lotGiftView(doc, gift, now),
      startedAt: a.current.startedAt,
      base: t.base,
      step: t.step,
      endAt: a.current.settledAt ?? t.endAt,
      limitAt: t.limitAt,
      settledAt: a.current.settledAt,
      outcome: a.current.outcome,
      nextAt: a.current.settledAt && s.autoAdvance ? (tradeTimes?.until ?? a.current.settledAt + s.revealSecs * 1000) : undefined,
      trade: tradeTimes && {
        ...tradeTimes,
        offers: (a.current.offers ?? []).map((id) => doc.gifts.find((g) => g.id === id)!).map((g) => ({ gift: lotGiftView(doc, g, now), ownerId: g.winnerId! })),
        trades: a.current.trades ?? [],
      },
      bids: a.current.bids.slice(-30).map((b) => ({ id: b.id, pid: b.pid, amount: b.amount, at: b.at })),
      minBid: nextMinBid(doc, a.current),
      eligibleCount: doc.participants.length - blocks.size,
    };
  }
  const soldList = doc.gifts
    .filter((g) => g.status === "sold" || g.status === "assigned")
    .sort((x, y) => (x.soldAt ?? 0) - (y.soldAt ?? 0))
    .map((g) => lotGiftView(doc, g, now));
  const upcoming = a.order
    .map((id) => doc.gifts.find((g) => g.id === id))
    .filter((g): g is Gift => !!g && g.status === "waiting")
    .map((g) => ({ number: g.number, wrapping: g.wrapping, forGroupId: g.forGroupId }));
  if (a.status === "setup")
    for (const g of doc.gifts.filter((g) => g.status === "waiting" && !a.order.includes(g.id)))
      upcoming.push({ number: g.number, wrapping: g.wrapping, forGroupId: g.forGroupId });

  const view: EventView = {
    now,
    version: doc.version,
    stamp: viewStamp(doc, role, pid, now),
    role,
    code: doc.code,
    name: doc.name,
    settings: s,
    groups: doc.groups,
    people,
    drawDone: !!doc.draw,
    drawAt: doc.draw?.at,
    tvScene: doc.tvScene,
    auction: {
      status: a.status,
      pauseNote: a.pauseNote,
      lot,
      total: doc.gifts.length,
      done: doc.gifts.filter((g) => g.winnerId || g.status === "passed").length,
      sold: soldList,
      upcoming,
    },
    // events from before 2026-12-13 also stored the lot number here, which told everyone who brought it
    feed: doc.feed.slice(-25).map((f) => ({ ...f, text: f.text.replace(/ registered a gift\. Lot #\d+ is in!$/, " registered a gift") })),
    giftCount: doc.gifts.length,
  };

  if (s.wishlistsPublic) {
    view.wishlists = {};
    for (const p of doc.participants) view.wishlists[p.id] = wishView(p.wishlist, pid, p.id);
  }

  // reveal show: "who was your Santa", stepped by the host on the TV
  if (doc.draw && doc.draw.revealIndex !== undefined && s.drawMode === "person") {
    // sorted, because Postgres may return the keys in another order and every screen must show the same pair
    const pairs = Object.entries(doc.draw.assignments).sort(([x], [y]) => (x < y ? -1 : 1)).map(([giver, recipient]) => ({ giver, recipient }));
    view.reveal = { index: doc.draw.revealIndex, pairs: pairs.slice(0, doc.draw.revealIndex + 1) };
  }

  // ---- me
  const p = role !== "tv" ? findP(doc, pid) : undefined;
  if (p) {
    const myGifts = doc.gifts.filter((g) => g.broughtBy === p.id).map(myGiftView);
    let drew: MeView["drew"];
    const target = doc.draw?.assignments[p.id];
    if (target) {
      if (s.drawMode === "person") {
        const r = findP(doc, target);
        if (r) drew = { kind: "person", person: people.find((x) => x.id === r.id)!, wishlist: wishView(r.wishlist, p.id, r.id), profile: r.profile };
      } else {
        const g = doc.groups.find((x) => x.id === target);
        if (g) drew = { kind: "group", group: g };
      }
    }
    const threads: ThreadView[] = [];
    if (s.drawMode === "person" && doc.draw) {
      const myRecipient = doc.draw.assignments[p.id];
      const mySanta = Object.entries(doc.draw.assignments).find(([, r]) => r === p.id)?.[0];
      if (myRecipient)
        threads.push({
          with: "giftee",
          messages: doc.messages
            .filter((m) => m.giverId === p.id && m.recipientId === myRecipient)
            .map((m) => ({ id: m.id, mine: m.fromGiver, text: m.text, at: m.at })),
        });
      if (mySanta)
        threads.push({
          with: "santa",
          messages: doc.messages
            .filter((m) => m.giverId === mySanta && m.recipientId === p.id)
            .map((m) => ({ id: m.id, mine: !m.fromGiver, text: m.text, at: m.at })),
        });
    }
    let canBid = false;
    let block: string | undefined;
    if (a.current && a.status === "running" && !a.current.settledAt) {
      const b = blocks.get(p.id);
      canBid = !b;
      block = b ? BLOCK_TEXT[b] : undefined;
    }
    const wonGift = doc.gifts.find((g) => g.winnerId === p.id);
    const trade = a.current?.tradeUntil
      ? {
          canOffer: !!wonGift && tradable.has(wonGift.id),
          offered: !!wonGift && !!a.current.offers?.includes(wonGift.id),
          blocks: Object.fromEntries([...takeBlocks].flatMap(([id, why]) => (why.get(p.id) ? [[id, why.get(p.id)!]] : []))),
        }
      : undefined;
    view.me = {
      id: p.id,
      name: p.name,
      emoji: p.emoji,
      color: p.color,
      groupId: p.groupId,
      isHost: p.isHost,
      hasPin: !!p.pinHash,
      tokens: balance(doc, p.id),
      profile: p.profile,
      wishlist: wishView(p.wishlist, p.id, p.id),
      drew,
      seenDraw: !!doc.draw?.seenBy.includes(p.id),
      gifts: myGifts,
      threads,
      canBid,
      bidBlock: block,
      ledger: doc.ledger.filter((e) => e.pid === p.id).slice(-50),
      won: wonGift ? lotGiftView(doc, wonGift, now) : undefined,
      trade,
    };
  }

  // ---- admin
  if (role === "admin") {
    const hidden = !s.showDrawToHost;
    const hostId = doc.participants.find((x) => x.isHost)?.id;
    view.admin = {
      adminKey: doc.adminKey,
      rules: doc.rules,
      games: doc.games,
      ledger: doc.ledger.slice(-200),
      people: doc.participants.map((x, i) => ({ ...people[i], key: x.key, lastSeenAt: x.lastSeenAt, online: false })),
      assignments: doc.draw && !hidden ? doc.draw.assignments : undefined,
      drawHidden: hidden,
      labels:
        doc.draw && s.drawMode === "group"
          ? doc.groups.map((g) => ({
              groupId: g.id,
              members: doc.participants.filter((x) => x.groupId === g.id).length,
              dealt: Object.values(doc.draw!.assignments).filter((id) => id === g.id).length,
              expected: doc.draw!.expected?.[g.id],
            }))
          : undefined,
      gifts: doc.gifts.map((g) => {
        const secret = hidden && g.broughtBy !== hostId;
        const sold = g.status === "sold" || g.status === "assigned";
        const v = myGiftView(g);
        return {
          ...v,
          title: secret ? "(hidden)" : v.title,
          description: secret ? undefined : v.description,
          hints: secret ? v.hints.map(() => "(hidden)") : v.hints,
          forPersonId: hidden ? undefined : v.forPersonId,
          isGag: secret ? undefined : v.isGag,
          broughtBy: secret && !sold ? "" : g.broughtBy,
          hidden: secret,
        };
      }),
      feasibility: doc.draw ? { ok: true } : checkDrawFeasible(doc),
      storage: "",
    };
  }
  return view;
}
