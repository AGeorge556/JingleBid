// End-to-end test over HTTP: node --import tsx scripts/e2e.ts http://localhost:3123
const BASE = process.argv[2] ?? "http://localhost:3123";
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.log("FAIL", m); } else console.log("ok  ", m); };
async function post(path: string, body: unknown): Promise<J> {
  const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  return { status: r.status, ...j };
}
async function get(path: string): Promise<J> {
  const r = await fetch(BASE + path);
  return { status: r.status, ...(await r.json()) };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const c = await post("/api/events", { name: "Christmas party", hostName: "Host" });
  ok(c.code && c.adminKey && c.playerKey, "create event");
  const { code, adminKey: a } = c;
  const A = (action: J) => post(`/api/e/${code}`, { a, action });
  let r = await A({ type: "updateSettings", settings: { openingSecs: 5, stepSecs: 2, revealSecs: 3, minIncrement: 5, startingBid: 5, startTokens: 100, hintEverySecs: 2 } });
  ok(r.status === 200, "fast timings");
  const tv0 = await get(`/api/e/${code}?tv=1`);
  const guys = tv0.groups.find((g: J) => g.name === "Guys").id, girls = tv0.groups.find((g: J) => g.name === "Girls").id;
  await A({ type: "editPerson", id: c.view?.admin?.people?.[0]?.id ?? (await get(`/api/e/${code}?a=${a}`)).admin.people[0].id, groupId: guys });
  r = await A({ type: "addPerson", names: "Mina, Youssef, Kirollos", groupId: guys });
  ok(r.status === 200, "host pre-adds guys");
  const names: [string, string][] = [["Sara", girls], ["Nour", girls], ["Marina", girls], ["Mariam", girls]];
  const keys: Record<string, string> = { Host: c.playerKey };
  for (const [n, g] of names) {
    const j = await post(`/api/e/${code}`, { action: { type: "join", name: n, pin: "1234", groupId: g } });
    ok(j.status === 200 && j.result.key, `${n} joins with PIN`);
    keys[n] = j.result.key;
  }
  for (const n of ["Mina", "Youssef", "Kirollos"]) {
    const j = await post(`/api/e/${code}`, { action: { type: "join", name: n, pin: "4321" } });
    ok(j.status === 200, `${n} claims pre-added name`);
    keys[n] = j.result.key;
  }
  const dup = await post(`/api/e/${code}`, { action: { type: "join", name: "Sara", pin: "9999" } });
  ok(dup.status === 401, "wrong PIN for a taken name is refused");
  for (let i = 0; i < 4; i++) await post(`/api/e/${code}`, { action: { type: "join", name: "Sara", pin: "9999" } });
  const locked = await post(`/api/e/${code}`, { action: { type: "join", name: "Sara", pin: "1234" } });
  ok(locked.status === 429, "wrong PINs are counted between requests, and five lock the name");
  const P = (n: string, action: J) => post(`/api/e/${code}`, { k: keys[n], action });
  r = await P("Sara", { type: "addWish", title: "Scented candle", price: "200" });
  ok(r.status === 200, "wishlist item added");
  r = await A({ type: "runDraw" });
  ok(r.status === 200, "group draw runs");
  for (const n of Object.keys(keys)) {
    r = await P(n, { type: "seeDraw" });
    const me = r.view.me;
    ok(me.drew && (me.drew.kind === "group" ? !!me.drew.group?.label : !!me.drew.person) && me.seenDraw, `${n} sees their draw`);
    r = await P(n, { type: "saveGift", title: `Gift from ${n}`, hints: ["It's soft", "You can use it daily", "Smells nice"], wrapping: "red paper" });
    ok(r.status === 200, `${n} registers a gift`);
  }
  const pv = await get(`/api/e/${code}?k=${keys.Sara}`);
  ok(!JSON.stringify(pv).includes("Gift from Mina"), "players can't see other gift titles");
  ok(!JSON.stringify(pv).includes(a), "players can't see the host key");
  const tv = await get(`/api/e/${code}?tv=1`);
  ok(!JSON.stringify(tv).includes("Gift from"), "TV can't see gift titles before the sale");
  // polling: a screen that is up to date gets a short answer, and being online is not a change to the event
  const same = await get(`/api/e/${code}?k=${keys.Sara}&have=${pv.stamp}`);
  ok(same.unchanged && same.now && !same.people, "an up-to-date screen isn't sent the event again");
  const host1 = await get(`/api/e/${code}?a=${a}`);
  ok(host1.version === pv.version, "opening a screen doesn't change the event");
  ok(host1.admin.people.find((p: J) => p.name === "Sara").online, "the host sees who is online");
  await P("Sara", { type: "addWish", title: "Fuzzy socks" });
  const newer = await get(`/api/e/${code}?k=${keys.Sara}&have=${pv.stamp}`);
  ok(newer.me?.wishlist.length === 2, "a screen that is behind gets the event");
  const gm = (await get(`/api/e/${code}?a=${a}`)).admin.games[0];
  r = await A({ type: "awardGame", gameId: gm.id, placings: [tv.people.find((p: J) => p.name === "Nour").id] });
  ok(r.status === 200, "game prize awarded");

  r = await A({ type: "startAuction" });
  ok(r.status === 200 && r.view.auction.status === "running", "auction starts");
  // concurrent random bidders
  const players = Object.keys(keys);
  let bids = 0, refused = 0, offers = 0, trades = 0, skips = 0;
  const t0 = Date.now();
  let done = false;
  const bidder = async (n: string) => {
    while (!done) {
      await sleep(300 + Math.random() * 900);
      const v = await get(`/api/e/${code}?k=${keys[n]}`);
      if (v.auction.status === "done") { done = true; return; }
      const trade = v.auction.lot?.trade;
      if (trade && v.now >= trade.opensAt && v.now < trade.until) {
        const wanted = trade.offers.find((o: J) => !v.me.trade.blocks[o.gift.id]);
        if (v.me.trade.canOffer && !v.me.trade.offered && Math.random() < 0.3) {
          if ((await P(n, { type: "offerGift", on: true })).status === 200) offers++;
        } else if (!v.me.won && wanted && (await P(n, { type: "takeGift", giftId: wanted.gift.id })).status === 200) trades++;
        continue;
      }
      if (!v.me.canBid || !v.auction.lot || v.auction.lot.settledAt) continue;
      if (Math.random() < 0.5) continue;
      const amt = v.auction.lot.minBid + (Math.random() < 0.3 ? 5 : 0);
      if (amt > v.me.tokens) continue;
      const b = await P(n, { type: "bid", amount: amt });
      if (b.status === 200) bids++; else refused++;
    }
  };
  const tvPoll = (async () => { while (!done) { await sleep(800); const v = await get(`/api/e/${code}?tv=1`); if (v.auction.status === "done") done = true; const t = v.auction.lot?.trade; if (t && v.now > t.opensAt + 12_000 && v.auction.done % 2 && (await A({ type: "nextLot" })).status === 200) skips++; if (Date.now() - t0 > 15 * 60_000) { done = true; } } })();
  await Promise.all([...players.map(bidder), tvPoll]);
  const fin = await get(`/api/e/${code}?a=${a}`);
  console.log(`auction ran ${(Date.now() - t0) / 1000}s, ${bids} bids accepted, ${refused} refused (races/rules), ${offers} gifts offered, ${trades} traded, ${skips} trade windows skipped`);
  ok(fin.auction.status === "done", "auction finished by itself");
  const winners = fin.auction.sold.map((g: J) => g.winnerId);
  ok(fin.auction.sold.length === players.length, `every gift handed out (${fin.auction.sold.length}/${players.length})`);
  ok(new Set(winners).size === winners.length, "one gift per person");
  ok(fin.people.every((p: J) => p.tokens >= 0), "no negative balances");
  ok(trades > 0 && skips > 0, "gifts were traded and the host skipped windows");
  const sum = (xs: number[]) => xs.reduce((x, y) => x + y, 0);
  ok(sum(fin.people.map((p: J) => p.tokens)) === players.length * 100 + gm.prizes[0] - sum(fin.auction.sold.map((g: J) => g.price)), "trades neither make nor lose coins");
  ok(fin.people.every((p: J) => p.wonGiftNumber), "everyone has a gift number");
  const gifts = fin.admin.gifts;
  const own = fin.auction.sold.filter((g: J) => { const raw = gifts.find((x: J) => x.id === g.id); return raw?.broughtBy && raw.broughtBy === g.winnerId; });
  ok(own.length === 0, "nobody won their own gift");
  const tvEnd = await get(`/api/e/${code}?tv=1`);
  ok(tvEnd.auction.sold.every((g: J) => g.broughtBy) && !JSON.stringify(tvEnd).includes("Gift from"), "TV shows who brought each gift, never what it is");
  console.log(fails ? `${fails} FAILURES` : "ALL E2E CHECKS PASSED");
  console.log("CODE", code);
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
