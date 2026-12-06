import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  applyMigrations,
  cleanDatabase,
  extractSessionCookie,
  getCurrentUser,
  ISO_TIMESTAMP,
  loginUser,
  registerAndActivate,
  signInWithGoogle,
} from "../utils";

const execFileAsync = promisify(execFile);
const API_ROOT = join(__dirname, "..", "..", "..", "..", "..");
const MIGRATIONS_DIR = join(API_ROOT, "app", "infra", "migrations");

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
    const google = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: true });
    await registerAndActivate({ username: "bia", email: "bia@test.com", password: "SecurePass!123" });
    const password = await loginUser({ email: "bia@test.com", password: "SecurePass!123" });

    expect((await currentUserBody(extractSessionCookie(google))).user.username_confirmed_at).toBeNull();
    expect((await currentUserBody(extractSessionCookie(password))).user.username_confirmed_at).toMatch(ISO_TIMESTAMP);
  });

  test("the migration backfills username_confirmed_at from created_at", async () => {
    const migrations = readdirSync(MIGRATIONS_DIR).filter((file) => file.endsWith(".ts"));
    await execFileAsync(
      join(API_ROOT, "node_modules", ".bin", "node-pg-migrate"),
      ["-j", "ts", "-m", "./app/infra/migrations", "up", String(migrations.length - 1)],
      { cwd: API_ROOT, env: { ...process.env, NODE_OPTIONS: "--import tsx" } },
    );
    await client.query(
      "INSERT INTO users (username, email, created_at) VALUES ('old', 'old@test.com', '2026-01-02T03:04:05.678Z')",
    );

    await applyMigrations();
    const result = await client.query("SELECT created_at, username_confirmed_at FROM users WHERE username = 'old'");

    expect(result.rows[0].username_confirmed_at).toEqual(new Date("2026-01-02T03:04:05.678Z"));
    expect(result.rows[0].username_confirmed_at).toEqual(result.rows[0].created_at);
  });
});
