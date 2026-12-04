import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

// MailCatcher from apps/api/app/infra/docker/docker-compose.yml.
const MAILCATCHER_URL = "http://localhost:1080";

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

test("home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Be Buzzy")).toBeVisible();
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
