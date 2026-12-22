import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

// MailCatcher from apps/api/app/infra/docker/docker-compose.yml.
const MAILCATCHER_URL = "http://localhost:1080";
// The API's own port: the invite route answers only a request that did not come through a proxy.
const API_INVITATIONS_URL = "http://localhost:8080/api/v1/invitations";

type CaughtEmail = { id: number; recipients: string[] };

const activationTokenFor = async (email: string): Promise<string> => {
  let message: CaughtEmail | undefined;
  await expect
    .poll(async () => {
      const messages = (await (await fetch(`${MAILCATCHER_URL}/messages`)).json()) as CaughtEmail[];
      message = messages.reverse().find((m) => m.recipients.some((r) => r.includes(email)));
      return message;
    })
    .toBeTruthy();
  const text = await (await fetch(`${MAILCATCHER_URL}/messages/${message!.id}.plain`)).text();
  const link = text.match(/https?:\/\/\S+/)?.[0];
  expect(link, "activation link in email").toBeTruthy();
  return new URL(link!).searchParams.get("token") ?? "";
};

// Sign-up only completes an invitation; the invite goes to the API's own port, never through the web origin.
const invite = async (email: string) => {
  const response = await fetch(API_INVITATIONS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  expect(response.status).toBe(201);
};

test("home page renders and leads to the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Seu dinheiro em ordem, sem planilha." })).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("the API answers on the web origin", async ({ page }) => {
  const response = await page.request.get("/api/v1/status");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.database.postgres_version).toMatch(/^V16/);
});

test("a person signs up, activates by email, logs in and keeps the session cookie", async ({ page }) => {
  const id = randomUUID().replace(/-/g, "").slice(0, 12);
  const user = { username: `e2e-${id}`, email: `e2e-${id}@test.com`, password: `Pass!${id}` };

  await invite(user.email);
  const created = await page.request.post("/api/v1/user", { data: user });
  expect(created.status()).toBe(201);

  const token = await activationTokenFor(user.email);
  const activated = await page.request.patch(`/api/v1/user/activate?${new URLSearchParams({ token })}`);
  expect(activated.status()).toBe(200);

  const login = await page.request.post("/api/v1/session/login", {
    data: { email: user.email, password: user.password },
  });
  expect(login.status()).toBe(200);

  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name.includes("session_token"))).toBe(true);

  const me = await page.request.get("/api/v1/user");
  expect(me.status()).toBe(200);
  expect((await me.json()).user.username).toBe(user.username);
});

test("a person logs in through the login page", async ({ page }) => {
  const id = randomUUID().replace(/-/g, "").slice(0, 12);
  const user = { username: `e2e-ui-${id}`, email: `e2e-ui-${id}@test.com`, password: `Pass!${id}` };
  await invite(user.email);
  expect((await page.request.post("/api/v1/user", { data: user })).status()).toBe(201);
  const token = await activationTokenFor(user.email);
  expect((await page.request.patch(`/api/v1/user/activate?${new URLSearchParams({ token })}`)).status()).toBe(200);

  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("E-mail ou senha incorretos.");

  await page.getByLabel("Senha", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/inicio$/);
  await expect(page.getByRole("heading", { level: 1, name: `Olá, ${user.username}` })).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name.includes("session_token"))).toBe(true);
});

test("the invite route answers 404 through the web origin and 201 on the API's own port", async ({ page }) => {
  const id = randomUUID().replace(/-/g, "").slice(0, 12);
  const email = `e2e-invite-${id}@test.com`;

  const proxied = await page.request.post("/api/v1/invitations", { data: { email } });
  expect(proxied.status()).toBe(404);

  const direct = await fetch(API_INVITATIONS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  expect(direct.status).toBe(201);
  expect(await direct.json()).toEqual({ username: `e2e-invite-${id}`, email });
});
