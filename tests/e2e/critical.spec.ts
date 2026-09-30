import { test, expect, request as playwrightRequest } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const FAMILY_LOGIN = process.env.E2E_FAMILY_LOGIN ?? "familia";
const FAMILY_PASSWORD = process.env.E2E_FAMILY_PASSWORD!;
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL!;
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD!;
const H = { "x-requested-with": "fetch" };

function tmpFile(name: string, bytes = crypto.randomBytes(3000)) {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "e2e-")), name);
  fs.writeFileSync(p, bytes);
  return p;
}

const name = `Teste E2E ${Date.now() % 10000}`;

test.describe.serial("critical flows", () => {
  test("1. login com usuário e senha → entra sem e-mail; 10. nome só no upload", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Primeiro acesso" })).toHaveCount(0);
    await page.getByRole("link", { name: "Entrar no álbum" }).click();
    await page.getByLabel("Usuário").fill(FAMILY_LOGIN);
    await page.getByLabel("Senha").fill(FAMILY_PASSWORD);
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page).toHaveURL(/\/photos/, { timeout: 45_000 });
    expect((await (await page.request.get("/api/me")).json()).nameConfirmed).toBe(false);
    // sem nome, o servidor recusa upload
    const r = await page.request.post("/api/uploads", { data: { filename: "x.bin", size: 1 }, headers: H });
    expect(r.status()).toBe(403);
    // o nome é pedido ao tentar enviar
    await page.goto("/upload");
    await page.getByRole("button", { name: "Selecionar arquivos" }).click();
    await page.getByLabel("Seu nome").fill(name);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText(`Prazer, ${name}!`)).toBeVisible();
    expect((await (await page.request.get("/api/me")).json()).displayName).toBe(name);
  });

  test("2. senha errada é recusada", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Usuário").fill(FAMILY_LOGIN);
    await page.getByLabel("Senha").fill("senha-errada-xyz");
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByText("Usuário ou senha incorretos.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("3-8. upload, duplicado, exclusão só pelo admin, restauração, download, pacote", async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto("/login");
    await page.getByLabel("Usuário").fill(FAMILY_LOGIN);
    await page.getByLabel("Senha").fill(FAMILY_PASSWORD);
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.waitForURL(/\/photos/, { timeout: 45_000 });
    await page.goto("/upload");
    await page.getByRole("button", { name: "Selecionar arquivos" }).click();
    await page.getByLabel("Seu nome").fill(name);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(page.getByText(`Prazer, ${name}!`)).toBeVisible();

    const bytes = crypto.randomBytes(5000);
    const f1 = tmpFile("e2e-a.bin", bytes);
    await page.goto("/upload");
    await page.locator('input[type=file]').first().setInputFiles(f1);
    await expect(page.getByText("Concluído", { exact: true })).toBeVisible({ timeout: 30_000 });

    // duplicate (same bytes, different name)
    await page.locator('input[type=file]').first().setInputFiles(tmpFile("e2e-b.bin", bytes));
    await expect(page.getByText("Duplicado — já está no álbum")).toBeVisible({ timeout: 30_000 });

    // find media id via API, individual download
    const me = await (await page.request.get("/api/me")).json();
    const list = await (await page.request.get(`/api/media?uploader=${me.id}`)).json();
    const id = list.items[0].id as string;
    const dl = await page.request.get(`/api/media/${id}/original`);
    expect(dl.status()).toBe(200);
    expect(Buffer.from(await dl.body()).equals(bytes)).toBe(true);

    // usuário comum NÃO exclui (nem a própria foto); admin sim
    expect((await page.request.delete(`/api/media/${id}`, { headers: H })).status()).toBe(403);
    expect((await page.request.post("/api/media/bulk-delete", { data: { ids: [id] }, headers: H })).status()).toBe(403);
    expect((await page.request.get(`/api/media/${id}`)).status()).toBe(200);
    const detail = await (await page.request.get(`/api/media/${id}`)).json();
    expect(detail.canDelete).toBe(false);
    const admin = await playwrightRequest.newContext({ baseURL: test.info().project.use.baseURL });
    expect((await admin.post("/api/admin/auth/login", { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, headers: H })).status()).toBe(200);
    expect((await admin.delete(`/api/media/${id}`, { headers: H })).status()).toBe(200);
    expect((await page.request.get(`/api/media/${id}`)).status()).toBe(404);

    // restore by re-upload
    await page.goto("/upload");
    await page.locator('input[type=file]').first().setInputFiles(tmpFile("e2e-c.bin", bytes));
    await expect(page.getByText("Restaurado — já existia no servidor")).toBeVisible({ timeout: 30_000 });
    expect((await page.request.get(`/api/media/${id}`)).status()).toBe(200);

    // package becomes available (worker debounce ~45s)
    await expect.poll(async () => {
      const r = await (await page.request.get("/api/packages")).json();
      return r.uploaders.find((u: { userId: string }) => u.userId === me.id)?.packages.some((p: { available: boolean }) => p.available) ?? false;
    }, { timeout: 80_000, intervals: [3000] }).toBe(true);
    await page.goto("/downloads");
    await expect(page.getByRole("link", { name: /Baixar 01/ }).first()).toBeVisible();
    // limpeza: artefatos de teste não ficam visíveis no álbum da família
    expect((await admin.delete(`/api/media/${id}`, { headers: H })).status()).toBe(200);
    await admin.dispose();
  });

  test("9. admin sees soft-deleted media", async ({ page }) => {
    const login = await page.request.post("/api/admin/auth/login", { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, headers: H });
    expect(login.status(), await login.text()).toBe(200);
    const r = await (await page.request.get("/api/admin/media?filter=deleted")).json();
    expect(Array.isArray(r.items)).toBe(true);
    await page.goto("/admin/media");
    await expect(page.getByRole("button", { name: "Excluídas" })).toBeVisible({ timeout: 30_000 });
  });

  test("download requires auth", async ({ request }) => {
    expect((await request.get("/api/media")).status()).toBe(401);
    expect((await request.get("/api/packages")).status()).toBe(401);
  });
});
