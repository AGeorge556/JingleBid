// Party-size load test: a TV, a host and N phones polling at the app's real pace, through a full auction.
//
//   1. node --import tsx scripts/load.ts http://localhost:3123 --db 5544     (a local Postgres on port 5544)
//   2. start the app with DATABASE_URL pointing at port 5545
//
// With --db, the script counts every byte Postgres sends to the app on port 5545. That is what a database plan bills.
// Give several addresses to spread the requests over several servers, as Vercel does.
// Other options: --people 35, --idle 60 (seconds before the auction), --auction 120 (stop early; 0 = play to the end),
// --cookie "name=value" (for a protected Vercel preview).
// Creates a test event, so never point it at the live site.
import net from "node:net";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { parseArgs } from "node:util";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { db: { type: "string" }, people: { type: "string", default: "35" }, idle: { type: "string", default: "60" }, auction: { type: "string", default: "0" }, cookie: { type: "string", default: "" } },
});
const BASES = positionals.length ? positionals : ["http://localhost:3123"];
if (BASES.some((b) => b.includes("jingle-bid.vercel.app"))) throw new Error("Refusing to create test data on the live site.");
const PEOPLE = Number(opt.people), IDLE = Number(opt.idle), AUCTION = Number(opt.auction);
type J = any; // eslint-disable-line @typescript-eslint/no-explicit-any

let trades = 0, dbBytes = 0, httpBytes = 0, requests = 0, errors = 0;
if (opt.db)
  net
    .createServer((app) => {
      const db = net.connect(Number(opt.db), "127.0.0.1");
      db.on("data", (b) => (dbBytes += b.length));
      app.pipe(db).pipe(app);
      app.on("error", () => db.destroy());
      db.on("error", () => app.destroy());
    })
    .listen(Number(opt.db) + 1, "127.0.0.1");

// a busy computer makes the app look slow, so the results say how late this script itself ran
const ownDelay = monitorEventLoopDelay();
ownDelay.enable();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const p95 = (xs: number[]) => Math.round(xs.slice().sort((a, b) => a - b)[Math.floor(xs.length * 0.95)] ?? 0);
const pollMs: number[] = [], bidMs: number[] = [], bidToTvMs: number[] = [];

async function call(path: string, body?: unknown): Promise<J> {
  const r = await fetch(BASES[requests++ % BASES.length] + path, {
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    headers: { "content-type": "application/json", cookie: opt.cookie },
  });
  const text = await r.text();
  httpBytes += text.length;
  if (r.status >= 500) { errors++; console.log("ERROR", r.status, text.slice(0, 200)); }
  return { status: r.status, ...JSON.parse(text) };
}

async function main() {
  if (opt.db) {
    console.log(`Counting database traffic on port ${Number(opt.db) + 1}. Waiting for the app at ${BASES.join(", ")}`);
    for (const b of BASES) while (!(await fetch(b).catch(() => null))) await sleep(1000);
  }
  // ---- an event as full as the real one will be
  const c = await call("/api/events", { name: "Load test", hostName: "Host" });
  const { code, adminKey: a } = c;
  const url = `/api/e/${code}`;
  const admin = (action: J) => call(url, { a, action });
  const groups = (await call(`${url}?tv=1`)).groups as J[];
  const keys: string[] = [c.playerKey];
  const as = (i: number, action: J) => call(url, { k: keys[i], action });
  await as(0, { type: "setProfile", profile: {}, groupId: groups[0].id });
  for (let i = 1; i < PEOPLE; i++) keys.push((await call(url, { action: { type: "join", name: `Guest number ${i}`, pin: "1234", groupId: groups[i % 2].id } })).result.key);
  await admin({ type: "runDraw" });
  for (let i = 0; i < PEOPLE; i++) {
    await as(i, { type: "setProfile", profile: { likes: "Coffee, board games and anything for the kitchen", dislikes: "Strong perfume", sizes: "Medium, shoes 42", colors: "Green, navy", allergies: "Nuts" } });
    for (let w = 0; w < 3; w++) await as(i, { type: "addWish", title: `A thoughtful wish number ${w + 1}`, price: "450 EGP", url: `https://shop.example.com/products/a-fairly-long-product-name-${i}-${w}?variant=123456789`, note: "Any colour is fine, the smaller size is better" });
    await as(i, { type: "saveGift", title: `Surprise gift ${i}`, description: "Chosen with care, comes with a card", wrapping: "Red paper with a gold bow", hints: ["You can hold it in one hand", "Useful in winter", "It goes well with tea"] });
    await as(i, { type: "seeDraw" });
  }
  const pids = (await call(`${url}?a=${a}`)).people.map((p: J) => p.id);
  for (const reason of ["Christmas trivia: 1st place", "Charades: 2nd place", "Ugly sweater: 1st place"]) await admin({ type: "award", pids, amount: 20, reason });

  // ---- screens
  let stop = false, live = false;
  const seenOnTv = new Map<string, number>();
  const screen = async (path: string, tv: boolean, onView?: (v: J) => Promise<void> | void) => {
    await sleep(Math.random() * 4000);
    let last: J = null;
    while (!stop) {
      const t = Date.now();
      const reply = await call(`${path}&have=${last?.stamp ?? ""}`).catch((e) => { errors++; console.log("ERROR", String(e)); return null; });
      pollMs.push(Date.now() - t);
      const v = reply?.unchanged ? { ...last, now: reply.now } : (last = reply);
      if (v?.auction) await onView?.(v);
      await sleep(tv ? (live ? 400 : 800) : live ? 800 : 4000);
    }
  };
  let final: J = null;
  const screens = [
    screen(`${url}?tv=1`, true, (v) => {
      for (const b of v.auction.lot?.bids ?? []) if (!seenOnTv.has(b.id)) { seenOnTv.set(b.id, Date.now()); bidToTvMs.push(Date.now() - b.at); }
      if (v.auction.status === "done") { final = v; stop = true; }
    }),
    screen(`${url}?a=${a}`, false),
    ...keys.map((k, i) =>
      screen(`${url}?k=${k}`, false, async (v) => {
        const lot = v.auction.lot;
        const trade = lot?.trade;
        if (trade && v.now >= trade.opensAt && v.now < trade.until) {
          const wanted = trade.offers.find((o: J) => !v.me.trade.blocks[o.gift.id]);
          if (v.me.trade.canOffer && !v.me.trade.offered && Math.random() < 0.01) await as(i, { type: "offerGift", on: true });
          else if (!v.me.won && wanted && Math.random() < 0.1 && (await as(i, { type: "takeGift", giftId: wanted.gift.id })).status === 200) trades++;
          return;
        }
        if (!live || !v.me.canBid || !lot || lot.settledAt || lot.minBid > v.me.tokens || Math.random() > 0.04) return;
        const t = Date.now();
        await as(i, { type: "bid", amount: lot.minBid });
        bidMs.push(Date.now() - t);
      }),
    ),
  ];
  const measure = async (name: string, secs: number) => {
    dbBytes = httpBytes = requests = 0;
    pollMs.length = 0;
    const v0 = (await call(`${url}?tv=1`)).version, t0 = Date.now();
    while (!stop && (secs === 0 || Date.now() - t0 < secs * 1000)) await sleep(200);
    const h = (Date.now() - t0) / 3_600_000;
    const v1 = (await call(`${url}?tv=1`)).version;
    const mb = (b: number) => Math.round(b / 1e6 / h);
    console.log(`${name}: ${Math.round(h * 3600)} s, database ${opt.db ? `${mb(dbBytes)} MB/h (${(dbBytes / 1e6).toFixed(1)} MB)` : "not counted"}, ` +
      `screens ${mb(httpBytes)} MB/h before compression, ${Math.round(requests / h / 3600)} requests/s, ${v1 - v0} saves, poll p95 ${p95(pollMs)} ms`);
  };
  await sleep(4000);
  await measure("before the auction", IDLE);
  const started = await admin({ type: "startAuction" });
  if (started.status !== 200) throw new Error(`The auction didn't start: ${started.error}`);
  live = true;
  await measure("auction", AUCTION);
  stop = true;
  await Promise.all(screens);
  console.log(`bids ${bidMs.length}, trades ${trades}, bid answered p95 ${p95(bidMs)} ms, bid to TV p95 ${p95(bidToTvMs)} ms, server errors ${errors}, this computer's own delay p95 ${Math.round(ownDelay.percentile(95) / 1e6)} ms`);
  let ok = errors === 0;
  if (AUCTION === 0) {
    const winners = new Set(final.auction.sold.map((g: J) => g.winnerId));
    console.log(`finished: ${winners.size} of ${PEOPLE} people have a gift`);
    ok = ok && trades > 0 && winners.size === PEOPLE && final.people.every((p: J) => p.tokens >= 0);
  }
  console.log(ok ? "LOAD TEST PASSED" : "LOAD TEST FAILED");
  process.exit(ok ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
