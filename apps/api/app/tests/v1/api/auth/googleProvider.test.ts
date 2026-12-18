import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import { applyMigrations, cleanDatabase } from "../utils";

const execFileAsync = promisify(execFile);
const API_ROOT = join(__dirname, "..", "..", "..", "..", "..");
const TSX = join(API_ROOT, "node_modules", ".bin", "tsx");
const PROBE = join(__dirname, "authProbe.ts");

type EnvOverrides = Record<string, string | undefined>;

const runProbe = async <T>(mode: string, overrides: EnvOverrides = {}): Promise<T> => {
  const env: NodeJS.ProcessEnv = { ...process.env, LOG_LEVEL: "silent" };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  const { stdout } = await execFileAsync(TSX, [PROBE, mode], { cwd: API_ROOT, env });
  const line = stdout
    .split("\n")
    .reverse()
    .find((l) => l.startsWith("PROBE:"));
  if (!line) {
    throw new Error(`probe printed no result: ${stdout}`);
  }
  return JSON.parse(line.slice("PROBE:".length)) as T;
};

beforeAll(async () => {
  await waitForServices();
});

beforeEach(async () => {
  const client = createClient();
  await client.connect();
  await cleanDatabase(client);
  await client.end();
  await applyMigrations();
});

describe("Google provider", () => {
  test("registers Google with the client from the environment and the default scopes", async () => {
    const { url } = await runProbe<{ url: string }>("signIn");
    const parsed = new URL(url);

    expect(parsed.host).toBe("accounts.google.com");
    expect(parsed.searchParams.get("client_id")).toBe("placeholder-google-client-id");
    expect(parsed.searchParams.get("redirect_uri")).toBe(`${process.env.BASE_URL}/api/auth/callback/google`);
    expect((parsed.searchParams.get("scope") ?? "").split(" ").sort()).toEqual(["email", "openid", "profile"]);
    expect(parsed.searchParams.has("prompt")).toBe(false);
    expect(parsed.searchParams.has("access_type")).toBe(false);
  });

  test("rejects when GOOGLE_CLIENT_SECRET is empty", async () => {
    const result = await runProbe<{ ok: boolean; isError?: boolean; error?: string }>("buildAuth", {
      GOOGLE_CLIENT_SECRET: "",
    });

    expect(result.ok).toBe(false);
    expect(result.isError).toBe(true);
    expect(result.error).toContain("GOOGLE_CLIENT_ID");
    expect(result.error).toContain("GOOGLE_CLIENT_SECRET");
  });

  test("rejects when GOOGLE_CLIENT_ID is unset", async () => {
    const result = await runProbe<{ ok: boolean; isError?: boolean; error?: string }>("buildAuth", {
      GOOGLE_CLIENT_ID: undefined,
    });

    expect(result.ok).toBe(false);
    expect(result.isError).toBe(true);
    expect(result.error).toContain("GOOGLE_CLIENT_ID");
    expect(result.error).toContain("GOOGLE_CLIENT_SECRET");
  });

  test("answers 500 on login when a Google value is missing", async () => {
    const missing = await runProbe<{ status: number }>("login", { GOOGLE_CLIENT_ID: undefined });
    const configured = await runProbe<{ status: number }>("login");

    expect(missing.status).toBe(500);
    expect(configured.status).toBe(401);
  });
});
