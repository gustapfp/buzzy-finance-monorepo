import { randomUUID } from "node:crypto";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

// The addresses of this run come from scripts/with-test-services.mjs.
const MAILCATCHER_URL = `http://localhost:${process.env.EMAIL_HTTP_PORT}`;
// The API's own port: the invite route answers only a request that did not come through a proxy.
const API_INVITATIONS_URL = `${process.env.BASE_URL}/api/v1/invitations`;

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
const invite = async (email: string): Promise<{ username: string; email: string }> => {
  const response = await fetch(API_INVITATIONS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { username: string; email: string };
};

const createActivatedUser = async (request: APIRequestContext, prefix: string) => {
  const id = randomUUID().replace(/-/g, "").slice(0, 12);
  const user = { username: `${prefix}-${id}`, email: `${prefix}-${id}@test.com`, password: `Pass!${id}` };
  await invite(user.email);
  expect((await request.post("/api/v1/user", { data: user })).status()).toBe(201);
  const token = await activationTokenFor(user.email);
  expect((await request.patch(`/api/v1/user/activate?${new URLSearchParams({ token })}`)).status()).toBe(200);
  return user;
};

// Answers the start route with a redirect to our own callback, as Google does after the person agrees.
// The start route is what gets routed: Playwright does not call a handler for the target of a redirect.
// `apps/api/app/tests/fakes/googleTokenEndpoint.mjs` says what the code carries.
const answerAsGoogle = async (page: Page, claims: { sub: string; email: string; email_verified: boolean }) => {
  await page.route("**/api/v1/session/login/google", async (route) => {
    const start = await route.fetch({ maxRedirects: 0 });
    expect(start.status()).toBe(302);
    const google = new URL(start.headers()["location"]);
    expect(google.origin).toBe("https://accounts.google.com");
    const callback = new URL(google.searchParams.get("redirect_uri")!);
    const code = Buffer.from(
      JSON.stringify({ ...claims, code_challenge: google.searchParams.get("code_challenge") }),
    ).toString("base64url");
    callback.search = new URLSearchParams({ code, state: google.searchParams.get("state")! }).toString();
    await route.fulfill({ response: start, headers: { ...start.headers(), location: callback.href } });
  });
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
  const user = await createActivatedUser(page.request, "e2e-ui");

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

test("a person signs out and the session ends", async ({ page }) => {
  const user = await createActivatedUser(page.request, "e2e-out");
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(user.email);
  await page.getByLabel("Senha", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/inicio$/);

  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/v1/user")).status()).toBe(401);

  await page.goto("/inicio");
  await expect(page).toHaveURL(/\/login$/);
});

test("an invited person signs in with Google and chooses a username", async ({ page }) => {
  const id = randomUUID().replace(/-/g, "").slice(0, 12);
  const invited = await invite(`e2e-google-${id}@test.com`);
  const username = `e2e-novo-${id}`;
  await answerAsGoogle(page, { sub: `sub-${id}`, email: invited.email, email_verified: true });

  await page.goto("/login");
  await page.getByRole("link", { name: "Entrar com Google" }).click();
  await expect(page).toHaveURL(/\/boas-vindas$/);
  const field = page.getByLabel("Nome de usuário");
  await expect(field).toHaveValue(invited.username);

  await field.fill(username);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page).toHaveURL(/\/inicio$/);
  await expect(page.getByRole("heading", { level: 1, name: `Olá, ${username}` })).toBeVisible();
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
