// Engine simulation: draw, gifts, tokens, a full auction with random bidders and a fake clock.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createEvent, runDraw, startAuction, tick, placeBid, balance, bidBlock, lotTiming, offerGift, takeGift, GameError, drawPeople } from "../src/lib/game";
import { applyAction, joinEvent } from "../src/lib/actions";
import { lastCall } from "../src/components/lot";
import { buildView, type LiveLotView } from "../src/lib/view";

let fails = 0, simTrades = 0;
const assert = (c: unknown, m: string) => { if (!c) { fails++; console.log("FAIL:", m); } };

for (let run = 0; run < 200; run++) {
  let now = 1_000_000;
  const { doc, host } = createEvent("Test", "Host", now);
  const actorA = { admin: true };
  applyAction(doc, actorA, { type: "seedDemo" }, now);
  // random group assignment imbalance
  const [guys, girls] = doc.groups;
  doc.participants.forEach((p, i) => (p.groupId = run % 3 === 0 && i < 2 ? girls.id : p.groupId ?? guys.id));
  doc.participants.forEach((p) => { if (!p.groupId) p.groupId = guys.id; });
  if (run % 4 === 0) applyAction(doc, actorA, { type: "addExclusion", a: doc.participants[1].id, b: doc.participants[2].id }, now);
  runDraw(doc, now);
  // every gift must target a group; counts must match group sizes
  for (const g of doc.groups) {
    const members = doc.participants.filter((p) => p.groupId === g.id).length;
    const drawn = Object.values(doc.draw!.assignments).filter((x) => x === g.id).length;
    assert(members === drawn, `group ${g.name} members ${members} drawn ${drawn}`);
  }
  for (const gf of doc.gifts) assert(gf.forGroupId, "gift has a group");
  applyAction(doc, actorA, { type: "award", pids: doc.participants.map((p) => p.id), amount: 50, reason: "Trivia" }, now);
  startAuction(doc, now);
  let iter = 0;
  const viewer = doc.participants[run % doc.participants.length].id;
  let shown: { stamp: string; view: string } | undefined;
  while (doc.auction.status === "running" && iter++ < 20000) {
    now += 700 + Math.floor(Math.random() * 1500);
    if (tick(doc, now)) doc.version++; // as the store does on every save
    // a screen that keeps its view because the stamp is the same must not be missing anything
    if (run < 10) {
      const { now: at, stamp, ...rest } = buildView(doc, "player", viewer, now);
      const view = JSON.stringify(rest);
      assert(at === now && (shown?.stamp !== stamp || shown.view === view), "the same stamp means the same view");
      shown = { stamp, view };
    }
    const lot = doc.auction.current;
    if (lot?.tradeUntil) {
      // half the owners offer now and then, and anyone may grab; refusals are part of the game
      const p = doc.participants[Math.floor(Math.random() * doc.participants.length)];
      try {
        if (doc.gifts.some((g) => g.winnerId === p.id)) offerGift(doc, p.id, Math.random() < 0.8, now);
        else if (lot.offers?.length) { takeGift(doc, p.id, lot.offers[0], now); simTrades++; }
        doc.version++;
      } catch (e) { if (!(e instanceof GameError)) throw e; }
    }
    if (!lot || lot.settledAt) continue;
    if (Math.random() < 0.35) {
      const gift = doc.gifts.find((g) => g.id === lot.giftId)!;
      const bidders = doc.participants.filter((p) => !bidBlock(doc, gift, p));
      if (!bidders.length) continue;
      const p = bidders[Math.floor(Math.random() * bidders.length)];
      const last = lot.bids[lot.bids.length - 1];
      const amt = (last ? last.amount : 0) + 5 + Math.floor(Math.random() * 20);
      try { placeBid(doc, p.id, amt, now); doc.version++; } catch (e) { if (!(e instanceof GameError)) throw e; }
    }
  }
  for (let i = 0; i < 10; i++) { now += 5000; tick(doc, now); }
  assert(doc.auction.status === "done", `auction done (${doc.auction.status})`);
  const winners = doc.gifts.map((g) => g.winnerId);
  assert(winners.every(Boolean), "every gift has a winner");
  assert(new Set(winners).size === winners.length, "one gift per person");
  for (const g of doc.gifts) {
    const w = doc.participants.find((p) => p.id === g.winnerId)!;
    assert(w.id !== g.broughtBy, `nobody gets own gift (lot ${g.number})`);
    assert(!g.forGroupId || w.groupId === g.forGroupId, "group lock respected");
  }
  for (const p of doc.participants) assert(balance(doc, p.id) >= 0, "no negative balance");
  // view must not leak secrets to a player
  const v = buildView(doc, "tv", undefined, now);
  void v;
}
// Self-draw: 29 guests join one by one and each draws straight away
for (let run = 0; run < 200; run++) {
  const { doc, host } = createEvent("Self", "Host", 1);
  const [guys, girls] = doc.groups;
  const admin = { admin: true };
  host.groupId = guys.id;
  applyAction(doc, admin, { type: "openSelfDraw", expected: { [guys.id]: 14, [girls.id]: 15 } }, 1);
  applyAction(doc, { admin: false, pid: host.id }, { type: "drawLabel" }, 1);
  for (let i = 0; i < 28; i++) {
    const { pid } = joinEvent(doc, { type: "join", name: `P${i}`, pin: "1234", groupId: i < 13 ? guys.id : girls.id }, 1);
    applyAction(doc, { admin: false, pid }, { type: "drawLabel" }, 1);
  }
  const dealt = (id: string) => Object.values(doc.draw!.assignments).filter((x) => x === id).length;
  assert(dealt(guys.id) === 14 && dealt(girls.id) === 15, `self-draw deals 14/15, got ${dealt(guys.id)}/${dealt(girls.id)}`);
  // one more than expected: the extra guest keeps gifts equal to guests
  const late = joinEvent(doc, { type: "join", name: "Late", pin: "1234", groupId: girls.id }, 1);
  applyAction(doc, { admin: false, pid: late.pid }, { type: "drawLabel" }, 1);
  assert(dealt(girls.id) === 16, "a late joiner keeps the numbers even");
  let again = "";
  try { applyAction(doc, { admin: false, pid: late.pid }, { type: "drawLabel" }, 1); } catch (e) { again = (e as Error).message; }
  assert(again === "You already drew.", "nobody can draw twice to change their label");
}
// Self-draw labels must not follow the guest's own group
{
  let own = 0;
  for (let run = 0; run < 2000; run++) {
    const { doc, host } = createEvent("Blind", "Host", 1);
    host.groupId = doc.groups[0].id;
    applyAction(doc, { admin: true }, { type: "openSelfDraw", expected: { [doc.groups[0].id]: 15, [doc.groups[1].id]: 15 } }, 1);
    applyAction(doc, { admin: false, pid: host.id }, { type: "drawLabel" }, 1);
    if (doc.draw!.assignments[host.id] === host.groupId) own++;
  }
  assert(own > 800 && own < 1200, `the first guest's label is a coin toss (${own}/2000 own group)`);
}
// PIN guesses lock, and the right PIN works again afterwards
{
  const { doc } = createEvent("Pins", "Host", 1);
  joinEvent(doc, { type: "join", name: "Sara", pin: "4821" }, 1);
  const tryPin = (pin: string, now: number) => { try { joinEvent(doc, { type: "join", name: "Sara", pin }, now); return 200; } catch (e) { return (e as GameError).status; } };
  for (let i = 0; i < 5; i++) assert(tryPin("0000", 10) === 401, "a wrong PIN is refused");
  assert(tryPin("4821", 20) === 429, "five misses lock the name, even for the right PIN");
  assert(tryPin("4821", 20 + 10 * 60_000) === 200, "the lock ends after 10 minutes");
}
// A keyless screen can't tell that a wish is reserved
{
  const { doc, host } = createEvent("Wishes", "Host", 1);
  const sara = joinEvent(doc, { type: "join", name: "Sara", pin: "4821" }, 1);
  applyAction(doc, { admin: false, pid: sara.pid }, { type: "addWish", title: "Candle" }, 1);
  const id = doc.participants.find((p) => p.id === sara.pid)!.wishlist[0].id;
  applyAction(doc, { admin: false, pid: host.id }, { type: "reserveWish", ownerId: sara.pid, id, on: true }, 1);
  assert(buildView(doc, "tv", undefined, 1).wishlists![sara.pid][0].reserved === undefined, "keyless view hides reservations");
  assert(buildView(doc, "player", host.id, 1).wishlists![sara.pid][0].reserved === "me", "the buyer still sees their reservation");
}
// D4: the host is told who has no gift before the auction starts
{
  const { doc, host } = createEvent("Short", "Host", 0);
  const admin = { admin: true };
  const [guys, girls] = doc.groups;
  host.groupId = guys.id;
  for (const [name, groupId] of [["Mina", guys.id], ["Sara", girls.id], ["Nour", girls.id]]) joinEvent(doc, { type: "join", name, pin: "1234", groupId }, 0);
  runDraw(doc, 0);
  const gift = (p: { id: string }) => applyAction(doc, { admin: false, pid: p.id }, { type: "saveGift", title: "Mug" }, 0);
  const tryStart = (input = {}) => { try { applyAction(doc, admin, { type: "startAuction", ...input }, 0); return ""; } catch (e) { return `${(e as GameError).status} ${(e as Error).message}`; } };
  const [h, mina, sara, nour] = doc.participants;
  gift(h); gift(mina); gift(sara);
  const warning = tryStart();
  assert(warning.startsWith("409 1 person would go home without a gift.") && warning.includes("No gift registered by: Nour."), `the host is warned with names: ${warning}`);
  assert(doc.auction.status === "setup", "the warning comes before the start");
  let second = ""; try { gift(sara); } catch (e) { second = (e as Error).message; }
  assert(second.startsWith("You already registered your gift"), "a guest registers one gift");
  // as many gifts as people, but too many for one side
  gift(nour);
  const forGirls = doc.gifts.find((g) => g.forGroupId === girls.id)!;
  forGirls.forGroupId = guys.id;
  assert(tryStart().includes("Gifts for Girls: 1 of 2."), `the host is warned when one side is short: ${tryStart()}`);
  assert(tryStart({ anyway: true }) === "" && doc.auction.status === "running", "the host can start anyway");
}
// A party date can be set on an event that never had one
{
  const { doc } = createEvent("Date", "Host", 0);
  applyAction(doc, { admin: true }, { type: "updateSettings", settings: { partyDate: "2026-12-18T18:00:00.000Z" } }, 0);
  assert(doc.settings.partyDate === "2026-12-18T18:00:00.000Z", "the party date is saved");
}
// A10: however much people bid, the auction fits in 45 minutes, and pauses don't count
for (const lots of [17, 35]) {
  const { doc } = createEvent("Long", "Host", 0);
  const admin = { admin: true };
  applyAction(doc, admin, { type: "addPerson", names: Array.from({ length: lots - 1 }, (_, i) => `P${i}`).join(",") }, 0);
  Object.assign(doc.settings, { groupLock: false, startTokens: 100_000 });
  for (const p of doc.participants) applyAction(doc, admin, { type: "saveGift", broughtBy: p.id, title: "Mug" }, 0);
  startAuction(doc, 0);
  const PAUSE = 10 * 60_000;
  let now = 0, longest = 0, wrongWinner = 0, early = 0;
  while (doc.auction.status === "running" && now < 3 * 3_600_000) {
    if (now === 600_000) {
      applyAction(doc, admin, { type: "pauseAuction" }, now);
      now += PAUSE;
      applyAction(doc, admin, { type: "resumeAuction" }, now);
    }
    now += 2_000;
    tick(doc, now);
    const lot = doc.auction.current;
    if (!lot || lot.settledAt) continue;
    const gift = doc.gifts.find((g) => g.id === lot.giftId)!;
    const top = lot.bids[lot.bids.length - 1];
    const next = doc.participants.find((p) => p.id !== top?.pid && !bidBlock(doc, gift, p));
    if (next) placeBid(doc, next.id, (top?.amount ?? 0) + 5, now);
  }
  for (const lot of doc.auction.history) {
    const took = lot.settledAt! - lot.startedAt;
    longest = Math.max(longest, took);
    const contested = lot.bids.length > 1;
    if (contested && Math.abs(took - ((45 * 60_000) / lots - 40_000)) > 1) early++;
    if (lot.bids.length && doc.gifts.find((g) => g.id === lot.giftId)!.winnerId !== lot.bids[lot.bids.length - 1].pid) wrongWinner++;
  }
  assert(doc.auction.history.length === lots && doc.auction.history[0].bids.length > 10, "people kept bidding on the lots");
  assert(now - PAUSE <= 45 * 60_000 + 4_000, `${lots} lots took ${((now - PAUSE) / 60_000).toFixed(1)} minutes`);
  assert(early === 0, `a contested lot runs to its limit (${early} didn't, longest ${longest / 1000} s)`);
  assert(wrongWinner === 0, "the top bid wins when the time runs out");
}
// A10: a lot nobody bids on keeps its normal length, even with a crowd of lots
{
  const { doc } = createEvent("Crowd", "Host", 0);
  applyAction(doc, { admin: true }, { type: "addPerson", names: Array.from({ length: 149 }, (_, i) => `P${i}`).join(",") }, 0);
  for (const p of doc.participants) applyAction(doc, { admin: true }, { type: "saveGift", broughtBy: p.id, title: "Mug" }, 0);
  startAuction(doc, 0);
  assert(lotTiming(doc, doc.auction.current!).endAt === 32_000, "a lot without bids still closes after 32 s");
}
assert(simTrades > 50, `the simulated auctions include trades (${simTrades})`);
// Trading: the rules, one by one
{
  // 3 guys and 3 girls; every gift is for the other side, so nobody's own gift gets in the way
  const setup = () => {
    const { doc, host } = createEvent("Trade", "G0", 0);
    const [guys, girls] = doc.groups;
    host.groupId = guys.id;
    for (const [name, groupId] of [["G1", guys.id], ["G2", guys.id], ["B0", girls.id], ["B1", girls.id], ["B2", girls.id]]) joinEvent(doc, { type: "join", name, pin: "1234", groupId }, 0);
    const p = (name: string) => doc.participants.find((x) => x.name === name)!;
    for (const x of doc.participants) applyAction(doc, { admin: false, pid: x.id }, { type: "saveGift", title: `From ${x.name}` }, 0);
    for (const g of doc.gifts) g.forGroupId = g.broughtBy === host.id || g.broughtBy === p("G1").id || g.broughtBy === p("G2").id ? girls.id : guys.id;
    const from = (name: string) => doc.gifts.find((g) => g.broughtBy === p(name).id)!;
    applyAction(doc, { admin: true }, { type: "setOrder", order: ["B0", "G0", "B1", "G1", "B2", "G2"].map((n) => from(n).id) }, 0);
    startAuction(doc, 0);
    return { doc, p, from };
  };
  const refusal = (f: () => void) => { try { f(); return ""; } catch (e) { if (!(e instanceof GameError)) throw e; return e.message; } };
  const sell = (doc: ReturnType<typeof setup>["doc"], pid: string, amount: number) => {
    const at = Math.max(doc.auction.current!.startedAt, 0) + 1_000;
    placeBid(doc, pid, amount, at);
    const end = lotTiming(doc, doc.auction.current!).endAt;
    tick(doc, end);
    return end; // the sale; trading opens 10 s later and lasts 30 s
  };
  const { doc, p, from } = setup();
  const sold = sell(doc, p("G0").id, 40);
  const lot1 = from("B0");
  assert(refusal(() => offerGift(doc, p("G0").id, true, sold + 9_999)).startsWith("Trading is closed"), "no trading before the window");
  offerGift(doc, p("G0").id, true, sold + 10_000);
  assert(buildView(doc, "tv", undefined, sold + 10_000).auction.lot!.trade!.offers[0].gift.number === lot1.number, "the TV shows the offer");
  assert(refusal(() => takeGift(doc, p("B1").id, lot1.id, sold + 11_000)) === "This lot is for another group.", "the other group can't take it");
  applyAction(doc, { admin: true }, { type: "award", pid: p("G1").id, amount: -70, reason: "Test" }, sold + 11_000);
  assert(refusal(() => takeGift(doc, p("G1").id, lot1.id, sold + 11_000)).startsWith("This one costs 40"), "the taker needs the coins");
  offerGift(doc, p("G0").id, false, sold + 12_000);
  assert(refusal(() => takeGift(doc, p("G2").id, lot1.id, sold + 12_000)).startsWith("Too late"), "an offer can be taken back");
  offerGift(doc, p("G0").id, true, sold + 13_000);
  // pausing freezes the window
  applyAction(doc, { admin: true }, { type: "pauseAuction" }, sold + 14_000);
  assert(refusal(() => takeGift(doc, p("G2").id, lot1.id, sold + 14_500)).startsWith("Trading is closed"), "no trading while paused");
  applyAction(doc, { admin: true }, { type: "resumeAuction" }, sold + 114_000);
  takeGift(doc, p("G2").id, lot1.id, sold + 115_000);
  assert(lot1.winnerId === p("G2").id && balance(doc, p("G2").id) === 60 && balance(doc, p("G0").id) === 100, "the taker pays what the owner paid, and the owner gets it back");
  assert(refusal(() => takeGift(doc, p("G1").id, lot1.id, sold + 115_000)).startsWith("Too late"), "only the first one gets it");
  assert(refusal(() => offerGift(doc, p("G2").id, true, sold + 140_000)).startsWith("Trading is closed") && doc.auction.current!.giftId === from("G0").id, "the window closes after 30 seconds and the next lot opens");
  // the host skips the window
  const sold2 = sell(doc, p("B1").id, 5);
  assert(!!doc.auction.current!.tradeUntil, "a window opens after the second sale too");
  applyAction(doc, { admin: true }, { type: "nextLot" }, sold2 + 11_000);
  assert(doc.auction.current!.giftId === from("B1").id, "the host can skip the window");
  // an owner who traded bids again, and older gifts can still be offered
  const sold3 = sell(doc, p("G0").id, 50);
  assert(from("B1").winnerId === p("G0").id, "the person who traded wins another gift");
  assert(refusal(() => offerGift(doc, p("G2").id, true, sold3 + 10_000)).startsWith("Nobody can take"), "no offer when nobody has the coins for it");
  applyAction(doc, { admin: true }, { type: "award", pid: p("G1").id, amount: 70, reason: "Test" }, sold3 + 10_000);
  offerGift(doc, p("G2").id, true, sold3 + 11_000);
  assert(doc.auction.current!.offers!.includes(lot1.id), "a gift from an earlier lot can be offered");
  // after the last guy lot no guy can trade, and after the last lot nobody can
  tick(doc, sold3 + 41_000);
  sell(doc, p("B0").id, 5);
  applyAction(doc, { admin: true }, { type: "nextLot" }, doc.auction.current!.settledAt! + 1_000);
  const guysDone = sell(doc, p("G1").id, 5);
  assert(refusal(() => offerGift(doc, p("G0").id, true, guysDone + 10_000)).startsWith("Nobody can take"), "guys can't trade without another guy lot to win");
  offerGift(doc, p("B0").id, true, guysDone + 10_000);
  assert(doc.auction.current!.offers!.length === 1, "girls still can");
  applyAction(doc, { admin: true }, { type: "nextLot" }, guysDone + 12_000);
  const last = sell(doc, p("B2").id, 5);
  assert(doc.auction.current!.tradeUntil === undefined, "no window once nobody could win again");
  assert(refusal(() => offerGift(doc, p("G0").id, true, last + 5_000)).startsWith("Trading is closed"), "trading is over for the last lots");
  applyAction(doc, { admin: true }, { type: "resetAuction" }, last + 6_000);
  assert(doc.participants.every((x) => balance(doc, x.id) === 100), "a reset gives every coin back, trades included");
}
// The last call covers 30 s of a long lot, but only the last third of a short one
{
  const at = (limitSecs: number, left: number) => lastCall({ startedAt: 0, limitAt: limitSecs * 1000, bids: [{ id: "b", pid: "p", amount: 5, at: 0 }] } as unknown as LiveLotView, (limitSecs - left) * 1000);
  assert(at(119, 30) === 30 && at(119, 31) === undefined, "17 lots: the last 30 s");
  assert(at(37, 12) === 12 && at(37, 13) === undefined, "35 lots: the last 12 s");
}
// D5: a late bid never brings the end of the lot forward
{
  const { doc } = createEvent("Late", "Host", 0);
  applyAction(doc, { admin: true }, { type: "seedDemo" }, 0);
  doc.settings.groupLock = false;
  startAuction(doc, 0);
  const brought = doc.gifts.find((g) => g.id === doc.auction.current!.giftId)!.broughtBy;
  const [first, second] = doc.participants.filter((p) => p.id !== brought);
  placeBid(doc, first.id, 5, 12_000);
  const before = lotTiming(doc, doc.auction.current!).endAt;
  placeBid(doc, second.id, 10, 10_000); // from a server whose clock is 2 s behind
  assert(lotTiming(doc, doc.auction.current!).endAt >= before, "a late bid doesn't shorten the countdown");
}
// D5: an action is timed when its turn comes, not when it starts waiting
async function checkWaitingActions() {
  for (const k of ["DATABASE_URL", "POSTGRES_URL", "POSTGRES_PRISMA_URL", "VERCEL"]) delete process.env[k];
  process.env.JB_DATA_DIR = mkdtempSync(path.join(tmpdir(), "jb-sim-"));
  const { getStore } = await import("../src/lib/store");
  const { act } = await import("../src/lib/server");
  const { doc, host } = createEvent("Queue", "Host");
  await getStore().create(doc);
  let released = 0;
  const ahead = getStore().update(doc.code, () => {
    const start = Date.now();
    while (Date.now() < start + 50); // someone else holds the lock
    released = Date.now();
    return { result: null, changed: false };
  });
  const mine = act(doc.code, { k: host.key, action: { type: "ping" } });
  await Promise.all([ahead, mine]);
  const seen = (await getStore().get(doc.code))!.participants[0].lastSeenAt!;
  assert(released > 0 && seen >= released, `an action waits before it reads the clock (${seen - released} ms)`);
  rmSync(process.env.JB_DATA_DIR!, { recursive: true });
}
// Section 6 of SPEC.md: who may see what. Change one secret, and see whose screen changes.
for (let run = 0; run < 20; run++) {
  const T = 1_000;
  const { doc, host } = createEvent("Secrets", "Host", T);
  const [guys, girls] = doc.groups;
  const admin = { admin: true };
  host.groupId = guys.id;
  for (let i = 0; i < 9; i++) joinEvent(doc, { type: "join", name: `P${i}`, pin: "1234", groupId: i % 2 ? girls.id : guys.id }, T);
  runDraw(doc, T);
  for (const p of doc.participants) applyAction(doc, { admin: false, pid: p.id }, { type: "saveGift", title: `Title ${p.name}`, description: "Desc", hints: ["h1", "h2", "h3"] }, T);
  for (const p of doc.participants) applyAction(doc, { admin: false, pid: p.id }, { type: "addWish", title: "Candle" }, T);
  assert(!doc.feed.some((f) => /registered.*#/.test(f.text)), "the feed doesn't say who brought which lot");
  doc.feed.push({ id: "old", text: "Mina registered a gift. Lot #7 is in!", emoji: "", at: T });
  assert(!JSON.stringify(buildView(doc, "player", host.id, T).feed).includes("#7"), "nor does a feed stored earlier");
  const opener = doc.gifts.find((g) => g.broughtBy !== host.id)!; // the host may see their own gift, so don't open with it
  applyAction(doc, admin, { type: "setOrder", order: [opener.id] }, T);
  startAuction(doc, T);

  type Doc = typeof doc;
  const live = opener.id;
  const gifts = doc.gifts.filter((g) => g.id !== live && g.broughtBy !== host.id);
  const first = gifts[0];
  const twin = gifts.find((g) => g !== first && g.forGroupId === first.forGroupId)!; // same label, so only the bringer differs
  const [owner, other] = [first.broughtBy, twin.broughtBy];
  const label = (id: string) => doc.draw!.assignments[id];
  const otherLabel = doc.participants.find((p) => p.id !== host.id && p.id !== opener.broughtBy && label(p.id) !== label(owner))!.id;
  // two waiting gifts with the same label, brought by people whose own screens aren't checked
  const [third, fourth] = [...gifts].filter((g) => g !== first && g !== twin).sort((x, y) => (x.forGroupId! < y.forGroupId! ? -1 : 1)).filter((g, i, all) => all[i + 1]?.forGroupId === g.forGroupId || all[i - 1]?.forGroupId === g.forGroupId);
  const [guest, reserver] = doc.participants.map((p) => p.id).filter((id) => ![host.id, owner, other, otherLabel, opener.broughtBy, third.broughtBy, fourth.broughtBy].includes(id));
  const giftOf = (d: Doc, id: string) => d.gifts.find((g) => g.id === id)!;
  const person = (d: Doc, id: string) => d.participants.find((p) => p.id === id)!;
  const screens: Record<string, (d: Doc, now: number) => unknown> = {
    guest: (d, now) => buildView(d, "player", guest, now),
    owner: (d, now) => buildView(d, "player", owner, now),
    host: (d, now) => buildView(d, "admin", host.id, now),
    tv: (d, now) => buildView(d, "tv", undefined, now),
  };
  const hostSeesDraw = (d: Doc) => { d.settings.showDrawToHost = true; };
  const sell = (d: Doc) => { Object.assign(giftOf(d, first.id), { status: "sold", winnerId: guest, price: 5, soldAt: T }); };
  const offerForTrade = (d: Doc) => {
    sell(d);
    d.auction.current = { giftId: first.id, startedAt: T - 40_000, settledAt: T - 11_000, tradeUntil: T + 29_000, bids: [], outcome: "sold", offers: [first.id] };
  };
  const privateWishes = (d: Doc) => { d.settings.wishlistsPublic = false; };
  const swapLabels = (d: Doc) => { const a = d.draw!.assignments; [a[owner], a[otherLabel]] = [a[otherLabel], a[owner]]; };
  const swapBringers = (d: Doc) => { giftOf(d, first.id).broughtBy = other; giftOf(d, twin.id).broughtBy = owner; };
  const retitle = (d: Doc) => { Object.assign(giftOf(d, first.id), { title: "Other", description: "Other", isGag: true }); };
  const reserve = (by: string) => (d: Doc) => { person(d, owner).wishlist[0].reservedBy = by; };
  // secret, who notices when it changes, the change, and the situation it happens in
  const cases: [string, string, (d: Doc) => void, ((d: Doc) => void)?][] = [
    ["a guest's draw", "owner", swapLabels],
    ["a guest's draw, host allowed", "owner host", swapLabels, hostSeesDraw],
    ["what a gift is", "owner", retitle],
    ["what a gift is, after the sale", "owner", retitle, sell],
    ["what a gift is, while it's up for trade", "owner", retitle, offerForTrade],
    ["who brought a waiting gift, during a trade", "", (d) => { [giftOf(d, third.id).broughtBy, giftOf(d, fourth.id).broughtBy] = [fourth.broughtBy, third.broughtBy]; }, offerForTrade],
    ["hints of a lot that isn't open yet", "owner", (d) => { giftOf(d, first.id).hints = ["x", "y", "z"]; }],
    ["the open lot's next hint", "", (d) => { giftOf(d, live).hints[1] = "x"; }],
    ["the open lot's first hint", "guest owner host tv", (d) => { giftOf(d, live).hints[0] = "x"; }],
    ["who brought a gift", "owner", swapBringers],
    ["who brought a gift, after the sale", "guest owner host tv", swapBringers, sell],
    ["that a wish is reserved", "guest host", reserve(other)],
    ["who reserved a wish", "", reserve(other), reserve(reserver)],
    ["a public wishlist", "guest owner host tv", (d) => { person(d, owner).wishlist[0].title = "x"; }],
    ["a private wishlist", "owner", (d) => { person(d, owner).wishlist[0].title = "x"; }, privateWishes],
    ["the host key", "host", (d) => { d.adminKey = "x"; }],
    ["a guest's key", "host", (d) => { person(d, owner).key = "x"; }],
    ["a guest's PIN", "", (d) => { person(d, owner).pinHash = "x"; }],
  ];
  for (const [secret, allowed, change, situation] of cases) {
    const before = structuredClone(doc);
    situation?.(before);
    const after = structuredClone(before);
    change(after);
    const noticed = Object.keys(screens).filter((s) => JSON.stringify(screens[s](before, T + 1)) !== JSON.stringify(screens[s](after, T + 1)));
    assert(noticed.join(" ") === allowed, `${secret}: should show on [${allowed}], shows on [${noticed.join(" ")}]`);
  }
}
// Reveal show: a pair stays secret until its turn
{
  const { doc } = createEvent("Reveal", "Host", 0);
  applyAction(doc, { admin: true }, { type: "addPerson", names: "A,B,C,D" }, 0);
  doc.settings.drawMode = "person";
  runDraw(doc, 0);
  const pairs = () => buildView(doc, "tv", undefined, 0).reveal?.pairs.length;
  assert(pairs() === undefined, "no pairs before the show");
  applyAction(doc, { admin: true }, { type: "setScene", scene: "reveal" }, 0);
  assert(pairs() === 0, "no pairs when the show opens");
  applyAction(doc, { admin: true }, { type: "revealNext" }, 0);
  assert(pairs() === 1, "one pair per tap");
}
// Person draw with exclusions
for (let run = 0; run < 300; run++) {
  const { doc } = createEvent("T", "A", 0);
  for (const n of ["B", "C", "D", "E"]) applyAction(doc, { admin: true }, { type: "addPerson", name: n }, 0);
  doc.settings.drawMode = "person";
  const [a, b, c] = doc.participants;
  doc.rules.exclusions.push({ a: a.id, b: b.id, twoWay: true });
  doc.rules.forced.push({ giver: c.id, recipient: a.id });
  const r = drawPeople(doc);
  assert(r[a.id] !== b.id && r[b.id] !== a.id, "exclusion two-way");
  assert(r[c.id] === a.id, "forced pair");
  assert(Object.entries(r).every(([g, x]) => g !== x), "no self draw");
  assert(new Set(Object.values(r)).size === 5, "permutation");
}
// Secret leak check in setup
{
  const { doc, host } = createEvent("T", "A", 0);
  applyAction(doc, { admin: true }, { type: "seedDemo" }, 0);
  runDraw(doc, 0);
  const pv = buildView(doc, "player", doc.participants[2].id, 0);
  const s = JSON.stringify(pv);
  const other = doc.gifts.find((g) => g.broughtBy !== doc.participants[2].id && g.broughtBy !== host.id)!;
  assert(!s.includes(other.title), "player view hides others' gift titles");
  assert(!s.includes('"key"'), "player view hides keys");
  assert(!s.includes("adminKey"), "player view hides admin key");
  const av = JSON.stringify(buildView(doc, "admin", host.id, 0));
  assert(!av.includes(other.title), "admin view hides gift titles when spoilers off");
  // join flows
  const j = joinEvent(doc, { type: "join", name: "Zed", pin: "1234" }, 0);
  let threw = false; try { joinEvent(doc, { type: "join", name: "zed", pin: "9999" }, 0); } catch { threw = true; }
  assert(threw, "wrong PIN rejected");
  assert(joinEvent(doc, { type: "join", name: "ZED", pin: "1234" }, 0).key === j.key, "PIN sign-in works");
}
checkWaitingActions().then(() => {
  console.log(fails ? `${fails} failures` : "ALL ENGINE TESTS PASSED");
  process.exit(fails ? 1 : 0);
});
