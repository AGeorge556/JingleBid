// Storage adapters. Postgres when a connection string is set (Vercel + Supabase/Neon),
// otherwise a JSON file on disk (handy for running the whole party from a laptop on home Wi-Fi).
import type { EventDoc, ID } from "./types";
import { GameError } from "./game";
import { promises as fs } from "fs";
import path from "path";

export interface Store {
  /** The returned document is shared with other requests: read it, never change it. */
  get(code: string): Promise<EventDoc | null>;
  create(doc: EventDoc): Promise<void>;
  /** Run fn on the latest document under a lock; saves when fn returns changed !== false. */
  update<T>(code: string, fn: (doc: EventDoc) => { result: T; changed?: boolean }): Promise<{ doc: EventDoc; result: T }>;
  /** Note that someone's screen is open. Kept outside the document, so it doesn't count as a change to the event. */
  touch(code: string, pid: ID, at: number): Promise<void>;
  lastTouches(code: string): Promise<Map<ID, number>>;
  remove(code: string): Promise<void>;
  kind: string;
}

function dbUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL || undefined;
}

// ---------------------------------------------------------------- Postgres
type Sql = import("postgres").Sql;
let sqlPromise: Promise<Sql> | null = null;

async function getSql(): Promise<Sql> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const postgres = (await import("postgres")).default;
      const sql = postgres(dbUrl()!, {
        max: 3,
        prepare: false, // works behind transaction poolers (Supabase, Neon)
        idle_timeout: 20,
        connect_timeout: 10,
        onnotice: () => {},
      });
      await sql`create table if not exists jb_events (
        code text primary key,
        doc jsonb not null,
        version integer not null default 1,
        updated_at timestamptz not null default now()
      )`;
      await sql`create table if not exists jb_seen (
        code text not null,
        pid text not null,
        at bigint not null,
        primary key (code, pid)
      )`;
      return sql;
    })().catch((e) => {
      sqlPromise = null;
      throw e;
    });
  }
  return sqlPromise;
}

// Every screen asks for the event about once a second, and database plans bill what the database sends.
// So each server keeps the last version it saw, and the database only sends the event when that is out of date.
// ponytail: cleared when it holds 100 events; use a real LRU if many parties ever run at once.
const cache = new Map<string, { version: number; doc: EventDoc }>();
const reading = new Map<string, Promise<EventDoc | null>>();

function remember(code: string, version: number, doc: EventDoc) {
  if (cache.size >= 100) cache.clear();
  if (version >= (cache.get(code)?.version ?? 0)) cache.set(code, { version, doc });
}

async function readLatest(sql: Sql | import("postgres").TransactionSql, code: string, lock: boolean): Promise<EventDoc | null> {
  const known = cache.get(code);
  const [row] = await sql<{ version: number; doc: EventDoc | null }[]>`
    select version, case when version = ${known?.version ?? 0} then null else doc end as doc
    from jb_events where code = ${code} ${lock ? sql`for update` : sql``}`;
  if (!row) return null;
  if (!row.doc) return known!.doc;
  remember(code, row.version, row.doc);
  return row.doc;
}

const pgStore: Store = {
  kind: "postgres",
  async get(code) {
    // screens that ask while this server is already reading share that one answer
    let read = reading.get(code);
    if (!read) {
      read = getSql().then((sql) => readLatest(sql, code, false)).finally(() => reading.delete(code));
      reading.set(code, read);
    }
    return read;
  },
  async create(doc) {
    const sql = await getSql();
    await sql`insert into jb_events (code, doc, version) values (${doc.code}, ${sql.json(doc as never)}, ${doc.version})`;
  },
  async update<T>(code: string, fn: (doc: EventDoc) => { result: T; changed?: boolean }) {
    const sql = await getSql();
    const out = await sql.begin(async (tx) => {
      const latest = await readLatest(tx, code, true);
      if (!latest) throw new GameError("Event not found.", 404);
      const doc = structuredClone(latest);
      const { result, changed } = fn(doc);
      if (changed !== false) {
        doc.version = (doc.version || 0) + 1;
        await tx`update jb_events set doc = ${tx.json(doc as never)}, version = ${doc.version}, updated_at = now() where code = ${code}`;
      }
      return { doc, result, saved: changed !== false };
    });
    const { doc, result, saved } = out as unknown as { doc: EventDoc; result: T; saved: boolean };
    // only after the commit, and as JSON, so the copy is what the database would have sent
    if (saved) remember(code, doc.version, JSON.parse(JSON.stringify(doc)));
    return { doc, result };
  },
  async touch(code, pid, at) {
    const sql = await getSql();
    await sql`insert into jb_seen (code, pid, at) values (${code}, ${pid}, ${at}) on conflict (code, pid) do update set at = excluded.at`;
  },
  async lastTouches(code) {
    const sql = await getSql();
    const rows = await sql<{ pid: ID; at: string }[]>`select pid, at from jb_seen where code = ${code}`;
    return new Map(rows.map((r) => [r.pid, Number(r.at)]));
  },
  async remove(code) {
    const sql = await getSql();
    await sql`delete from jb_events where code = ${code}`;
    await sql`delete from jb_seen where code = ${code}`;
  },
};

// ---------------------------------------------------------------- JSON file
const DATA_DIR = process.env.JB_DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data");
const mem = new Map<string, EventDoc>();
const touches = new Map<string, Map<ID, number>>();
let loaded = false;
let chain: Promise<unknown> = Promise.resolve();

function lock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

async function loadAll() {
  if (loaded) return;
  loaded = true;
  try {
    const files = await fs.readdir(DATA_DIR);
    for (const f of files) {
      if (!f.endsWith(".json")) continue;
      const doc = JSON.parse(await fs.readFile(path.join(/*turbopackIgnore: true*/ DATA_DIR, f), "utf8")) as EventDoc;
      mem.set(doc.code, doc);
    }
  } catch {
    /* empty */
  }
}

async function persist(doc: EventDoc) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const file = path.join(/*turbopackIgnore: true*/ DATA_DIR, `${doc.code}.json`);
  await fs.writeFile(file + ".tmp", JSON.stringify(doc));
  await fs.rename(file + ".tmp", file);
}

const fileStore: Store = {
  kind: "file",
  async get(code) {
    await loadAll();
    const d = mem.get(code);
    return d ? (structuredClone(d) as EventDoc) : null;
  },
  async create(doc) {
    await loadAll();
    await lock(async () => {
      mem.set(doc.code, structuredClone(doc));
      await persist(doc);
    });
  },
  async update(code, fn) {
    await loadAll();
    return lock(async () => {
      const cur = mem.get(code);
      if (!cur) throw new GameError("Event not found.", 404);
      const doc = structuredClone(cur) as EventDoc;
      const { result, changed } = fn(doc);
      if (changed !== false) {
        doc.version = (doc.version || 0) + 1;
        mem.set(code, doc);
        await persist(doc);
      }
      return { doc, result };
    });
  },
  async touch(code, pid, at) {
    touches.set(code, (touches.get(code) ?? new Map()).set(pid, at));
  },
  async lastTouches(code) {
    return touches.get(code) ?? new Map();
  },
  async remove(code) {
    await loadAll();
    await lock(async () => {
      touches.delete(code);
      mem.delete(code);
      await fs.rm(path.join(/*turbopackIgnore: true*/ DATA_DIR, `${code}.json`), { force: true });
    });
  },
};

export function getStore(): Store {
  if (dbUrl()) return pgStore;
  if (process.env.VERCEL)
    throw new GameError(
      "No database is connected yet. In Vercel, open this project's Storage tab, add a free Postgres database (Supabase or Neon), then redeploy.",
      503,
    );
  return fileStore;
}

export function storeKind(): string {
  return dbUrl() ? "postgres" : process.env.VERCEL ? "missing" : "file";
}
