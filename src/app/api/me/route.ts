import { z } from "zod";
import { handle, readJson } from "@/server/http";
import { claimName, renameUser, requireMember, requireUser } from "@/server/services/auth";
export const dynamic = "force-dynamic";
export const GET = handle(async () => {
  const u = await requireUser();
  return Response.json({ id: u.id, email: u.email, displayName: u.displayName, nameConfirmed: u.nameConfirmed, isAdmin: u.role === "ADMIN" });
});
const Body = z.object({ displayName: z.string().max(100) });
export const PATCH = handle(async (req) => {
  const u = await requireMember();
  const b = await readJson(req, Body.parse);
  if (u.nameConfirmed) await renameUser(u.id, b.displayName);
  else await claimName(u.id, b.displayName);
  return Response.json({ ok: true });
});
