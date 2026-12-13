import { getStore, storeKind } from "./store";
import { GameError, tick } from "./game";
import { applyAction, joinEvent, type ActionInput, type Actor } from "./actions";
import { buildView, type Role } from "./view";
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

export async function readView(codeRaw: string, k: string | null, a: string | null, tv: boolean) {
  const code = codeRaw.toUpperCase();
  const store = getStore();
  const now = Date.now();
  let doc = await store.get(code);
  if (!doc) throw new GameError("No event with that code.", 404);
  let actor = resolveActor(doc, k, a);
  const probe = structuredClone(doc);
  const needsTick = tick(probe, now);
  const me = actor.pid ? doc.participants.find((p) => p.id === actor.pid) : undefined;
  const needsSeen = !!me && !tv && (!me.lastSeenAt || now - me.lastSeenAt > SEEN_EVERY);
  if (needsTick || needsSeen) {
    const r = await store.update(code, (d) => {
      const changed = tick(d, now);
      const m = actor.pid ? d.participants.find((p) => p.id === actor.pid) : undefined;
      let seen = false;
      if (m && !tv && (!m.lastSeenAt || now - m.lastSeenAt > SEEN_EVERY)) {
        m.lastSeenAt = now;
        seen = true;
      }
      return { result: null, changed: changed || seen };
    });
    doc = r.doc;
    actor = resolveActor(doc, k, a);
  }
  const view = buildView(doc, roleOf(actor, tv), actor.pid, now);
  if (view.admin) view.admin.storage = storeKind();
  return view;
}

export async function act(codeRaw: string, body: { k?: string; a?: string; action: ActionInput; tv?: boolean }) {
  const code = codeRaw.toUpperCase();
  const store = getStore();
  const now = Date.now();
  if (!body?.action?.type) throw new GameError("Missing action.");
  const { doc, result } = await store.update<Record<string, unknown> & ({ actor: Actor } | { refused: GameError })>(code, (d) => {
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
  return { result: rest, view };
}
