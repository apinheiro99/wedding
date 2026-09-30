import { z } from "zod";
import { handle, readJson } from "@/server/http";
import { guestLogin, setSessionCookie } from "@/server/services/auth";
import { clientIp, rateLimit } from "@/server/services/ratelimit";

const Body = z.object({ login: z.string().max(200), password: z.string().max(200) });
export const POST = handle(async (req) => {
  await rateLimit(`family:${clientIp(req)}`, 10, 600);
  const b = await readJson(req, Body.parse);
  const s = await guestLogin(b.login, b.password, req.headers.get("user-agent"));
  await setSessionCookie("USER", s.token, s.maxAge);
  return Response.json({ ok: true });
});
