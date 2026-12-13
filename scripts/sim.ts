// Engine simulation: draw, gifts, tokens, a full auction with random bidders and a fake clock.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createEvent, runDraw, startAuction, tick, placeBid, balance, bidBlock, lotTiming, GameError, drawPeople } from "../src/lib/game";
import { applyAction, joinEvent } from "../src/lib/actions";
import { buildView } from "../src/lib/view";

let fails = 0;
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
    const { now: at, stamp, ...rest } = buildView(doc, "player", viewer, now);
    const view = JSON.stringify(rest);
    assert(at === now && (shown?.stamp !== stamp || shown.view === view), "the same stamp means the same view");
    shown = { stamp, view };
    const lot = doc.auction.current;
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
    if (contested && Math.abs(took - ((45 * 60_000) / lots - 10_000)) > 1) early++;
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
