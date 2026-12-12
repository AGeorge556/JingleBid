import { getAuth } from "@/lib/auth/server";

type Handlers = ReturnType<ReturnType<typeof getAuth>["handler"]>;

const forward =
  (method: keyof Handlers): Handlers[keyof Handlers] =>
  (req, ctx) =>
    getAuth().handler()[method](req, ctx);

export const GET = forward("GET");
export const POST = forward("POST");
export const PUT = forward("PUT");
export const PATCH = forward("PATCH");
export const DELETE = forward("DELETE");
