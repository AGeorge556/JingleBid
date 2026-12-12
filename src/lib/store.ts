// Storage adapters. Postgres when a connection string is set (Vercel + Supabase/Neon),
// otherwise a JSON file on disk (handy for running the whole party from a laptop on home Wi-Fi).
import type { EventDoc } from "./types";
import { GameError } from "./game";
import { promises as fs } from "fs";
import path from "path";

export interface Store {
  get(code: string): Promise<EventDoc | null>;
  create(doc: EventDoc): Promise<void>;
  /** Run fn on the latest document under a lock; saves when fn returns changed !== false. */
  update<T>(code: string, fn: (doc: EventDoc) => { result: T; changed?: boolean }): Promise<{ doc: EventDoc; result: T }>;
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
      return sql;
    })().catch((e) => {
      sqlPromise = null;
      throw e;
    });
  }
  return sqlPromise;
}

const pgStore: Store = {
  kind: "postgres",
  async get(code) {
    const sql = await getSql();
    const rows = await sql<{ doc: EventDoc }[]>`select doc from jb_events where code = ${code}`;
    return rows[0]?.doc ?? null;
  },
  async create(doc) {
    const sql = await getSql();
    await sql`insert into jb_events (code, doc, version) values (${doc.code}, ${sql.json(doc as never)}, ${doc.version})`;
  },
  async update<T>(code: string, fn: (doc: EventDoc) => { result: T; changed?: boolean }) {
    const sql = await getSql();
    const out = await sql.begin(async (tx) => {
      const rows = await tx<{ doc: EventDoc }[]>`select doc from jb_events where code = ${code} for update`;
      if (!rows[0]) throw new GameError("Event not found.", 404);
      const doc = rows[0].doc;
      const { result, changed } = fn(doc);
      if (changed !== false) {
        doc.version = (doc.version || 0) + 1;
        await tx`update jb_events set doc = ${tx.json(doc as never)}, version = ${doc.version}, updated_at = now() where code = ${code}`;
      }
      return { doc, result };
    });
    return out as unknown as { doc: EventDoc; result: T };
  },
  async remove(code) {
    const sql = await getSql();
    await sql`delete from jb_events where code = ${code}`;
  },
};

// ---------------------------------------------------------------- JSON file
const DATA_DIR = process.env.JB_DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data");
const mem = new Map<string, EventDoc>();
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
  async remove(code) {
    await loadAll();
    await lock(async () => {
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
