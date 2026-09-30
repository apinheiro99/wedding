import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { setupHarness, type Harness } from "./harness";
import { db } from "@/server/db";
import { ensureBooted } from "@/server/bootstrap";
import { guestLogin, sessionFromToken, claimName } from "@/server/services/auth";

let h: Harness;
beforeAll(async () => { h = await setupHarness(); await ensureBooted(); });
afterAll(async () => { await h.teardown(); });

const login = () => guestLogin("familia", "segredo123", "test");

describe("login da família", () => {
  it("recusa usuário ou senha errados", async () => {
    await expect(guestLogin("familia", "errada", null)).rejects.toMatchObject({ status: 401 });
    await expect(guestLogin("outro", "segredo123", null)).rejects.toMatchObject({ status: 401 });
  });

  it("entra sem e-mail: cria convidado sem nome confirmado", async () => {
    const s = await login();
    const u = await sessionFromToken(s.token, "USER");
    expect(u).not.toBeNull();
    expect(u!.nameConfirmed).toBe(false);
    expect(u!.role).toBe("USER");
  });

  it("claimName define o nome e a pasta", async () => {
    const s = await login();
    const u = (await sessionFromToken(s.token, "USER"))!;
    const id = await claimName(u.id, "  Maria   Silva ");
    expect(id).toBe(u.id);
    const after = (await sessionFromToken(s.token, "USER"))!;
    expect(after.displayName).toBe("Maria Silva");
    expect(after.nameConfirmed).toBe(true);
    const f = (await db().query("SELECT folder_name FROM users WHERE id = $1", [u.id])).rows[0].folder_name;
    expect(f).toMatch(/^Maria-Silva__/);
  });

  it("mesmo nome em outro login cai no mesmo álbum e descarta o convidado vazio", async () => {
    const a = await login();
    const ua = (await sessionFromToken(a.token, "USER"))!;
    await claimName(ua.id, "João Pereira");
    const b = await login();
    const ub = (await sessionFromToken(b.token, "USER"))!;
    expect(ub.id).not.toBe(ua.id);
    const target = await claimName(ub.id, "joão pereira");
    expect(target).toBe(ua.id);
    expect((await sessionFromToken(b.token, "USER"))!.id).toBe(ua.id);
    expect((await db().query("SELECT 1 FROM users WHERE id = $1", [ub.id])).rowCount).toBe(0);
  });

  it("nome vazio é recusado e nome já definido não muda por claimName", async () => {
    const s = await login();
    const u = (await sessionFromToken(s.token, "USER"))!;
    await expect(claimName(u.id, "   ")).rejects.toMatchObject({ status: 400 });
    await claimName(u.id, "Ana Lima");
    await expect(claimName(u.id, "Outra")).rejects.toMatchObject({ status: 400 });
  });
});
