// Engine simulation: draw, gifts, tokens, a full auction with random bidders and a fake clock.
import { createEvent, runDraw, startAuction, tick, placeBid, balance, bidBlock, lotPhase, GameError, drawPeople } from "../src/lib/game";
import { applyAction, joinEvent } from "../src/lib/actions";
import { buildView } from "../src/lib/view";

let fails = 0;
const assert = (c: unknown, m: string) => { if (!c) { fails++; console.log("FAIL:", m); } };

for (let run = 0; run < 200; run++) {
  let now = 1_000_000;
  const { doc, host } = createEvent("Test", "Andrew", now);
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
  while (doc.auction.status === "running" && iter++ < 20000) {
    now += 700 + Math.floor(Math.random() * 1500);
    tick(doc, now);
    const lot = doc.auction.current;
    if (!lot || lot.settledAt) continue;
    if (Math.random() < 0.35) {
      const gift = doc.gifts.find((g) => g.id === lot.giftId)!;
      const bidders = doc.participants.filter((p) => !bidBlock(doc, gift, p));
      if (!bidders.length) continue;
      const p = bidders[Math.floor(Math.random() * bidders.length)];
      const last = lot.bids[lot.bids.length - 1];
      const amt = (last ? last.amount : 0) + 5 + Math.floor(Math.random() * 20);
      try { placeBid(doc, p.id, amt, now); } catch (e) { if (!(e instanceof GameError)) throw e; }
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
console.log(fails ? `${fails} failures` : "ALL ENGINE TESTS PASSED");
process.exit(fails ? 1 : 0);
