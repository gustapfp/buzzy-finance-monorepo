import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import { applyMigrations, cleanDatabase, runAuthProbe as runProbe } from "../utils";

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
