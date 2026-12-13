// Core data model. One event is stored as one JSON document so every change
// happens atomically under a single row lock (or a single in-process mutex).

export type ID = string;

export type DrawMode = "person" | "group" | "none";
// person: classic Secret Santa, you draw a named person.
// group:  blind twist, you draw a group ("a guy", "a girl", ...), not a person.
// none:   no draw, everyone just brings a gift for "anyone".

export type TokenMode = "fixed" | "earned" | "both";

export interface Group {
  id: ID;
  name: string; // e.g. "Guys"
  label: string; // shown when drawn, e.g. "a guy"
  emoji: string;
}

export interface WishItem {
  id: ID;
  title: string;
  url?: string;
  price?: string;
  note?: string;
  reservedBy?: ID; // hidden from the owner
  createdAt: number;
}

export interface Profile {
  likes?: string;
  dislikes?: string;
  sizes?: string;
  colors?: string;
  allergies?: string;
}

export interface Participant {
  id: ID;
  name: string;
  emoji: string;
  color: string;
  groupId?: ID;
  key: string; // personal secret (personal link)
  pinHash?: string; // optional 4-digit pin to sign in on another device
  pinMisses?: number; // wrong PINs in a row
  pinLockedUntil?: number;
  joinedAt: number;
  lastSeenAt?: number;
  wishlist: WishItem[];
  profile: Profile;
  isHost?: boolean;
}

export interface Gift {
  id: ID;
  number: number; // lot number shown on the TV
  broughtBy: ID;
  forGroupId?: ID; // in group draw mode, the group this gift is for
  forPersonId?: ID; // in person draw mode
  title: string; // secret until sold
  description?: string; // secret until sold
  hints: string[]; // up to 3, unlock one by one on the TV
  wrapping?: string; // e.g. "big red box", shown on TV so people can spot it
  isGag?: boolean;
  // outcome
  winnerId?: ID;
  price?: number;
  soldAt?: number;
  status: "waiting" | "live" | "sold" | "passed" | "assigned";
  createdAt: number;
}

export interface Bid {
  id: ID;
  pid: ID;
  amount: number;
  at: number;
}

export interface Lot {
  giftId: ID;
  startedAt: number;
  bids: Bid[];
  settledAt?: number;
  outcome?: "sold" | "passed";
  // trade window after the sale, only when a trade is possible
  tradeUntil?: number;
  offers?: ID[]; // gift ids up for trade
  trades?: Trade[];
}

export interface Trade {
  giftId: ID;
  from: ID;
  to: ID;
  price: number;
}

export type AuctionStatus = "setup" | "running" | "paused" | "finale" | "done";

export interface AuctionState {
  status: AuctionStatus;
  order: ID[]; // gift ids in lot order
  current?: Lot;
  history: Lot[];
  pausedAt?: number;
  pauseNote?: string;
  finaleAt?: number;
}

export interface LedgerEntry {
  id: ID;
  pid: ID;
  amount: number; // + earned, - spent
  reason: string;
  kind: "start" | "game" | "bonus" | "adjust" | "purchase" | "refund";
  at: number;
}

export interface Game {
  id: ID;
  name: string;
  emoji: string;
  prizes: number[]; // tokens for 1st, 2nd, 3rd ...
  createdAt: number;
}

export interface Message {
  id: ID;
  // A message thread is between the Santa (giver) and the person/group they drew.
  // threadOwner = the giver; to make the conversation anonymous we only ever expose
  // "Santa" or "Your giftee" labels to each side.
  giverId: ID;
  recipientId: ID;
  fromGiver: boolean;
  text: string;
  at: number;
}

export interface FeedItem {
  id: ID;
  text: string;
  emoji: string;
  at: number;
}

export interface Settings {
  budget: number;
  currency: string;
  partyDate?: string; // ISO date-time
  drawMode: DrawMode;
  wishlistsPublic: boolean; // everyone can see everyone's wishlist (useful in group mode)
  showDrawToHost: boolean;
  // tokens
  tokenMode: TokenMode;
  startTokens: number;
  tokenName: string; // e.g. "Jingle Coins"
  // auction
  openingSecs: number; // time to place the first bid
  stepSecs: number; // length of each "going once/twice/three times" step
  revealSecs: number; // time the TV shows the sold gift before the next lot
  minIncrement: number;
  startingBid: number;
  oneWinPerPerson: boolean;
  groupLock: boolean; // only members of the gift's group can bid (group draw mode)
  noOwnGift: boolean;
  autoAdvance: boolean;
  hintEverySecs: number; // unlock the next hint after this many seconds
  voice: boolean; // TV announces with speech synthesis
  sounds: boolean;
}

export interface Draw {
  at: number;
  // giverId -> recipient person id (person mode) or group id (group mode)
  assignments: Record<ID, ID>;
  seenBy: ID[];
  revealed: boolean; // reveal show done (who was your Santa)
  revealIndex?: number; // reveal show cursor on the TV
  expected?: Record<ID, number>; // self-draw: how many people the host expects in each group
}

export interface Rules {
  exclusions: { a: ID; b: ID; twoWay: boolean }[]; // a cannot draw b (and b cannot draw a if twoWay)
  forced: { giver: ID; recipient: ID }[];
}

export interface EventDoc {
  id: ID;
  code: string; // join code, e.g. "XMAS42"
  name: string;
  adminKey: string;
  createdAt: number;
  version: number;
  settings: Settings;
  groups: Group[];
  participants: Participant[];
  rules: Rules;
  draw?: Draw;
  gifts: Gift[];
  auction: AuctionState;
  ledger: LedgerEntry[];
  games: Game[];
  messages: Message[];
  feed: FeedItem[];
  tvScene: "lobby" | "auction" | "leaderboard" | "reveal" | "wishes";
}
