import { createEvent, GameError } from "@/lib/game";
import { getStore } from "@/lib/store";
import { errorResponse } from "@/lib/server";
import { clampStr } from "@/lib/util";

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { name?: string; hostName?: string; demo?: boolean };
    const hostName = clampStr(body.hostName, 40);
    if (!hostName) throw new GameError("Type your name so guests know who's hosting.");
    const store = getStore();
    let created = null;
    for (let i = 0; i < 5 && !created; i++) {
      const { doc, host } = createEvent(clampStr(body.name, 60), hostName);
      if (await store.get(doc.code)) continue;
      host.lastSeenAt = Date.now();
      await store.create(doc);
      created = { code: doc.code, adminKey: doc.adminKey, playerKey: host.key };
    }
    if (!created) throw new GameError("Couldn't make a unique code. Try again.");
    return Response.json(created);
  } catch (e) {
    return errorResponse(e);
  }
}
