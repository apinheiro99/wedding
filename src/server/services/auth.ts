import { setContextUser } from "../context";
import { cookies } from "next/headers";
import { config } from "../config";
import { db, tx, type Queryable } from "../db";
import { randomToken, sha256Hex, verifyPassword, hashPassword, safeEqual } from "../crypto";
import { normalizeEmail } from "../domain/email";
import { HttpError, badRequest, forbidden, unauthorized } from "../http";
import { getSetting, setSetting } from "./settings";
import { userFolderName } from "../storage";
import { log } from "../log";

export const USER_COOKIE = "wp_sid";
export const ADMIN_COOKIE = "wp_asid";

export type SessionUser = { id: string; email: string; displayName: string; nameConfirmed: boolean; role: "USER" | "ADMIN"; sessionKind: "USER" | "ADMIN" };

function cookieOpts(maxAgeSec: number) {
  return {
    httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: maxAgeSec,
    secure: config().NODE_ENV === "production",
  };
}

// ---------- family login ----------

/** Valida o usuário/senha compartilhados da família. */
export async function checkFamilyCredential(login: string, password: string): Promise<void> {
  const expectedLogin = (await getSetting("family_login")) ?? "";
  const hash = await getSetting("family_password_hash");
  const loginOk = safeEqual(login.trim().toLowerCase(), expectedLogin);
  const passOk = hash ? await verifyPassword(hash, password) : false;
  if (!loginOk || !passOk) {
    log.warn("auth.family_failed", { attemptedLogin: login.trim().slice(0, 60), loginMatched: loginOk });
    throw new HttpError(401, "INVALID_FAMILY_CREDENTIAL", "Usuário ou senha incorretos.");
  }
  log.info("auth.family_ok");
}

/** Login da família: cria um convidado sem nome (o nome é pedido no primeiro upload) e já abre a sessão. */
export async function guestLogin(login: string, password: string, userAgent: string | null) {
  await checkFamilyCredential(login, password);
  return tx(async (c) => {
    const ins = await c.query(
      `WITH nid AS (SELECT gen_random_uuid() AS id)
       INSERT INTO users (id, email, display_name, folder_name, name_confirmed)
       SELECT id, 'convidado-' || id::text || '@convidado.invalid', 'Convidado', 'convidado__' || left(id::text, 8), false FROM nid
       RETURNING id`,
    );
    const userId = ins.rows[0].id as string;
    await c.query("INSERT INTO audit_events (type, user_id) VALUES ('USER_CREATED', $1)", [userId]);
    log.info("auth.guest_created", { userId });
    return createSession(userId, "USER", userAgent, c);
  });
}

export async function setFamilyCredential(login: string, password: string) {
  log.info("admin.family_credential_changed", { login: login.trim().toLowerCase() });
  if (password.length < 6) throw badRequest("A senha precisa ter ao menos 6 caracteres.");
  await setSetting("family_login", login.trim().toLowerCase());
  await setSetting("family_password_hash", await hashPassword(password));
}

function cleanName(raw: string) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 60) throw badRequest("Informe um nome de até 60 caracteres.");
  return name;
}

/**
 * Define o nome de um convidado que ainda não se identificou (pedido no primeiro upload).
 * Se já existe alguém com esse nome, a sessão passa a ser dessa pessoa (mesmo álbum, em outro aparelho/login);
 * o convidado vazio é descartado.
 */
export async function claimName(userId: string, rawName: string) {
  const name = cleanName(rawName);
  return tx(async (c) => {
    const me = await c.query("SELECT name_confirmed FROM users WHERE id = $1 FOR UPDATE", [userId]);
    if (!me.rowCount || me.rows[0].name_confirmed) throw badRequest("Seu nome já foi definido.");
    const same = await c.query(
      `SELECT id FROM users WHERE role = 'USER' AND status = 'ACTIVE' AND name_confirmed AND lower(display_name) = lower($1) AND id <> $2
       ORDER BY created_at LIMIT 1`, [name, userId]);
    if (same.rowCount) {
      const target = same.rows[0].id as string;
      await c.query("UPDATE sessions SET user_id = $1 WHERE user_id = $2", [target, userId]);
      await c.query("DELETE FROM audit_events WHERE user_id = $1", [userId]);
      await c.query("DELETE FROM users WHERE id = $1", [userId]);
      log.info("auth.name_merged", { from: userId, to: target });
      return target;
    }
    await c.query(
      "UPDATE users SET display_name = $2, folder_name = $3, name_confirmed = true, updated_at = now() WHERE id = $1",
      [userId, name, userFolderName(name, userId)]);
    log.info("auth.name_set", { userId });
    return userId;
  });
}

// ---------- sessions ----------

export async function createSession(userId: string, kind: "USER" | "ADMIN", userAgent: string | null, q: Queryable = db()) {
  log.info("auth.session_created", { userId, kind });
  const token = randomToken();
  const ttlDays = kind === "ADMIN" ? 1 : config().SESSION_TTL_DAYS;
  await q.query(
    `INSERT INTO sessions (token_hash, user_id, kind, expires_at, user_agent)
     VALUES ($1, $2, $3, now() + make_interval(days => $4), $5)`,
    [sha256Hex(token), userId, kind, ttlDays, userAgent?.slice(0, 200) ?? null],
  );
  return { token, maxAge: ttlDays * 86400 };
}

export async function sessionFromToken(token: string | undefined, kind: "USER" | "ADMIN"): Promise<SessionUser | null> {
  if (!token) return null;
  const r = await db().query(
    `SELECT s.id AS sid, s.last_seen_at, u.id, u.email, u.display_name, u.name_confirmed, u.role, u.status
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.kind = $2 AND s.revoked_at IS NULL AND s.expires_at > now()`,
    [sha256Hex(token), kind],
  );
  const row = r.rows[0];
  if (!row || row.status !== "ACTIVE") return null;
  if (kind === "ADMIN" && row.role !== "ADMIN") return null;
  // sliding renewal at most once per hour
  if (Date.now() - new Date(row.last_seen_at).getTime() > 3600_000) {
    const days = kind === "ADMIN" ? 1 : config().SESSION_TTL_DAYS;
    await db().query("UPDATE sessions SET last_seen_at = now(), expires_at = now() + make_interval(days => $2) WHERE id = $1", [row.sid, days]);
  }
  const su: SessionUser = { id: row.id, email: row.email, displayName: row.display_name, nameConfirmed: row.name_confirmed, role: row.role, sessionKind: kind };
  setContextUser(su);
  return su;
}

export async function revokeSession(token: string | undefined) {
  log.info("auth.logout");
  if (token) await db().query("UPDATE sessions SET revoked_at = now() WHERE token_hash = $1", [sha256Hex(token)]);
}

/** Current user: personal session, or an admin session (admin may use the site as a user). */
export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return (await sessionFromToken(jar.get(USER_COOKIE)?.value, "USER")) ?? (await sessionFromToken(jar.get(ADMIN_COOKIE)?.value, "ADMIN"));
}

export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw unauthorized();
  return u;
}

/** Participante que já disse o nome: só esses enviam fotos. */
export async function requireNamedMember(): Promise<SessionUser> {
  const u = await requireMember();
  if (!u.nameConfirmed) throw new HttpError(403, "NAME_REQUIRED", "Diga seu nome antes de enviar fotos.");
  return u;
}

/** Participante comum (sessão USER). O admin vê tudo, mas não envia fotos nem tem conta pessoal. */
export async function requireMember(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role === "ADMIN") throw forbidden("O administrador não envia fotos nem tem conta pessoal.");
  return u;
}

export async function requireAdmin(): Promise<SessionUser> {
  const jar = await cookies();
  const u = await sessionFromToken(jar.get(ADMIN_COOKIE)?.value, "ADMIN");
  if (!u) throw unauthorized("Login administrativo necessário.");
  return u;
}

export async function setSessionCookie(kind: "USER" | "ADMIN", token: string, maxAge: number) {
  (await cookies()).set(kind === "ADMIN" ? ADMIN_COOKIE : USER_COOKIE, token, cookieOpts(maxAge));
}
export async function clearCookie(name: string) {
  (await cookies()).delete(name);
}

export async function adminLogin(rawEmail: string, password: string) {
  const email = normalizeEmail(rawEmail);
  const r = await db().query("SELECT id, password_hash FROM users WHERE lower(email) = $1 AND role = 'ADMIN' AND status = 'ACTIVE'", [email]);
  const ok = r.rows[0]?.password_hash ? await verifyPassword(r.rows[0].password_hash, password) : false;
  if (!ok) {
    log.warn("admin.login_failed", { email, knownAdmin: !!r.rowCount });
    throw new HttpError(401, "INVALID_CREDENTIALS", "E-mail ou senha incorretos.");
  }
  log.info("admin.login", { email, userId: r.rows[0].id });
  return r.rows[0].id as string;
}

export async function renameUser(userId: string, rawName: string) {
  const name = cleanName(rawName);
  await db().query("UPDATE users SET display_name = $2, updated_at = now() WHERE id = $1", [userId, name]);
}
