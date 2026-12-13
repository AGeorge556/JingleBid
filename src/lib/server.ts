import { getStore, storeKind } from "./store";
import { GameError, tick } from "./game";
import { applyAction, joinEvent, type ActionInput, type Actor } from "./actions";
import { bidBlocks, buildView, viewStamp, type EventView, type Role, type Unchanged } from "./view";
import type { EventDoc } from "./types";

export function errorResponse(e: unknown) {
  if (e instanceof GameError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "Something went wrong on the server. Try again in a moment." }, { status: 500 });
}

function resolveActor(doc: EventDoc, k?: string | null, a?: string | null): Actor {
  const admin = !!a && a === doc.adminKey;
  const p = k ? doc.participants.find((x) => x.key === k) : undefined;
  if (k && !p && !admin) throw new GameError("This personal link isn't valid anymore. Join again or ask the host.", 401);
  return { admin, pid: p?.id };
}

function roleOf(actor: Actor, tv: boolean): Role {
  if (actor.admin) return "admin";
  if (actor.pid && !tv) return "player";
  return "tv";
}

const SEEN_EVERY = 15_000;
const ONLINE_FOR = 30_000;
const lastTouch = new Map<string, number>(); // when this server last noted each person

async function notePresence(code: string, pid: string, now: number) {
  if (now - (lastTouch.get(pid) ?? 0) < SEEN_EVERY) return;
  lastTouch.set(pid, now);
  // "online" is only a dot on the host's screen, so it must never break a guest's screen
  await getStore().touch(code, pid, now).catch((e) => console.error(`Couldn't save presence for ${code}/${pid}`, e));
}

async function addPresence(view: EventView, now: number) {
  if (!view.admin) return;
  const seen = await getStore().lastTouches(view.code);
  for (const p of view.admin.people) {
    const at = Math.max(p.lastSeenAt ?? 0, seen.get(p.id) ?? 0);
    p.lastSeenAt = at || undefined;
    p.online = now - at < ONLINE_FOR;
  }
}

interface ViewRequest {
  k: string | null;
  a: string | null;
  tv: boolean;
  have: string | null; // the stamp of the view the screen already shows
}

// The store hands every screen the same document until it changes, so this is worked out once per change.
const blocksByDoc = new WeakMap<EventDoc, ReturnType<typeof bidBlocks>>();

function sharedBlocks(doc: EventDoc) {
  let blocks = blocksByDoc.get(doc);
  if (!blocks) blocksByDoc.set(doc, (blocks = bidBlocks(doc)));
  return blocks;
}

export async function readView(codeRaw: string, { k, a, tv, have }: ViewRequest): Promise<EventView | Unchanged> {
  const code = codeRaw.toUpperCase();
  const store = getStore();
  let now = Date.now();
  let doc = await store.get(code);
  if (!doc) throw new GameError("No event with that code.", 404);
  let actor = resolveActor(doc, k, a);
  const probe = structuredClone(doc);
  const needsTick = tick(probe, now);
  const me = actor.pid ? doc.participants.find((p) => p.id === actor.pid) : undefined;
  // the first visit marks them as joined, which belongs to the event; after that it's only presence
  const firstVisit = !!me && !tv && !me.lastSeenAt;
  if (me && !tv) await notePresence(code, me.id, now);
  if (needsTick || firstVisit) {
    const r = await store.update(code, (d) => {
      now = Date.now();
      const changed = tick(d, now);
      const m = firstVisit ? d.participants.find((p) => p.id === actor.pid) : undefined;
      if (m) m.lastSeenAt = now;
      return { result: null, changed: changed || !!m };
    });
    doc = r.doc;
    actor = resolveActor(doc, k, a);
  }
  const role = roleOf(actor, tv);
  // the host's view also shows who is online, which the stamp doesn't cover
  if (role !== "admin" && have === viewStamp(doc, role, actor.pid, now)) return { now, unchanged: true };
  const view = buildView(doc, role, actor.pid, now, sharedBlocks(doc));
  if (view.admin) view.admin.storage = storeKind();
  await addPresence(view, now);
  return view;
}

export async function act(codeRaw: string, body: { k?: string; a?: string; action: ActionInput; tv?: boolean }) {
  const code = codeRaw.toUpperCase();
  const store = getStore();
  let now = Date.now();
  if (!body?.action?.type) throw new GameError("Missing action.");
  const { doc, result } = await store.update<Record<string, unknown> & ({ actor: Actor } | { refused: GameError })>(code, (d) => {
    now = Date.now(); // this action may have waited for others, so its time starts when its turn does
    if (body.action.type === "join") {
      try {
        const r = joinEvent(d, body.action, now);
        return { result: { ...r, actor: { pid: r.pid, admin: !!body.a && body.a === d.adminKey } } };
      } catch (e) {
        // save the wrong-PIN count before refusing; throwing here would roll it back
        if (e instanceof GameError && e.status === 401) return { result: { refused: e } };
        throw e;
      }
    }
    const actor = resolveActor(d, body.k, body.a);
    const out = applyAction(d, actor, body.action, now) ?? {};
    return { result: { ...out, actor } };
  });
  if ("refused" in result) throw result.refused;
  const { actor, ...rest } = result as { actor: Actor } & Record<string, unknown>;
  const view = buildView(doc, roleOf(actor, !!body.tv), actor.pid, now);
  if (view.admin) view.admin.storage = storeKind();
  await addPresence(view, now);
  return { result: rest, view };
}
