import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  applyMigrations,
  applyMigrationsBefore,
  cleanDatabase,
  extractSessionCookie,
  getCurrentUser,
  inviteUser,
  ISO_TIMESTAMP,
  loginUser,
  registerAndActivate,
  signInWithGoogle,
} from "../utils";

let client: Client;

beforeAll(async () => {
  await waitForServices();
  client = createClient();
  await client.connect();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  await cleanDatabase(client);
});

const currentUserBody = async (cookie: string) => {
  const response = await getCurrentUser(cookie);
  expect(response.status).toBe(200);
  return (await response.json()) as { user: { username_confirmed_at: string | null } };
};

describe("users.username_confirmed_at", () => {
  test("GET user shows username_confirmed_at for both kinds of account", async () => {
    await applyMigrations();
    await inviteUser("ana@test.com");
    const google = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: true });
    await registerAndActivate({ username: "bia", email: "bia@test.com", password: "SecurePass!123" });
    const password = await loginUser({ email: "bia@test.com", password: "SecurePass!123" });

    expect((await currentUserBody(extractSessionCookie(google))).user.username_confirmed_at).toBeNull();
    expect((await currentUserBody(extractSessionCookie(password))).user.username_confirmed_at).toMatch(ISO_TIMESTAMP);
  });

  test("the migration backfills username_confirmed_at from created_at", async () => {
    await applyMigrationsBefore("google-sign-in");
    await client.query(
      "INSERT INTO users (username, email, created_at) VALUES ('old', 'old@test.com', '2026-01-02T03:04:05.678Z')",
    );

    await applyMigrations();
    const result = await client.query("SELECT created_at, username_confirmed_at FROM users WHERE username = 'old'");

    expect(result.rows[0].username_confirmed_at).toEqual(new Date("2026-01-02T03:04:05.678Z"));
    expect(result.rows[0].username_confirmed_at).toEqual(result.rows[0].created_at);
  });
});
