import type { NextRequest } from "next/server";
import { act, errorResponse, readView } from "@/lib/server";

export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const sp = req.nextUrl.searchParams;
    const view = await readView(code, { k: sp.get("k"), a: sp.get("a"), tv: sp.get("tv") === "1", have: sp.get("have") });
    return Response.json(view, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await ctx.params;
    const body = await req.json();
    const out = await act(code, body);
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
