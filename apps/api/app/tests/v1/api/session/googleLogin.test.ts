import { createHash } from "node:crypto";
import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  applyMigrations,
  applyMigrationsBefore,
  cleanDatabase,
  createUser,
  deleteAllEmails,
  extractSessionCookie,
  googleCallback,
  googleCode,
  inviteUser,
  listEmails,
  loginUser,
  registerAndActivate,
  runAuthProbe,
  signInWithGoogle,
  startGoogleLogin,
} from "../utils";

const WEBAPP_URL = process.env.WEBAPP_URL ?? "";
const loginError = (code: string) => `${WEBAPP_URL}/login?error=${code}`;

const ANA = { username: "anasouza", email: "ana@test.com", password: "SecurePass!123" };

let client: Client;

const count = async (table: "users" | "account" | "session" | "verification") => {
  const result = await client.query(`SELECT count(*)::int AS total FROM ${table}`);
  return result.rows[0].total as number;
};

const counts = async () => ({
  users: await count("users"),
  account: await count("account"),
  session: await count("session"),
});

const userByEmail = async (email: string) => {
  const result = await client.query("SELECT * FROM users WHERE email = $1", [email]);
  return result.rows[0];
};

const accountsOf = async (userId: string) => {
  const result = await client.query(
    "SELECT provider_id, account_id FROM account WHERE user_id = $1 ORDER BY provider_id",
    [userId],
  );
  return result.rows as { provider_id: string; account_id: string }[];
};

const expectRefusal = (response: Response, code: string) => {
  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe(loginError(code));
  expect(response.headers.getSetCookie()).toEqual([]);
};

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
  await applyMigrations();
});

describe("GET /api/v1/session/login/google", () => {
  test("start route redirects to Google with a Lax state cookie", async () => {
    const { response, location, state } = await startGoogleLogin();
    const google = new URL(location);
    const stateCookie = response.headers.getSetCookie().find((cookie) => cookie.startsWith("better-auth.state="));

    expect(response.status).toBe(302);
    expect(google.host).toBe("accounts.google.com");
    expect(google.pathname).toBe("/o/oauth2/v2/auth");
    expect(google.searchParams.get("client_id")).toBe("placeholder-google-client-id");
    expect(google.searchParams.get("redirect_uri")).toBe(`${process.env.BASE_URL}/api/auth/callback/google`);
    expect(state.length).toBeGreaterThan(0);
    expect(stateCookie).toBeDefined();
    expect(stateCookie?.toLowerCase()).toContain("samesite=lax");
    expect(stateCookie?.toLowerCase()).toContain("httponly");
    expect(await count("verification")).toBe(1);
  });

  test("start route refuses other methods with 405", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const { response } = await startGoogleLogin(method);
      expect(response.status).toBe(405);
    }
  });
});

describe("PKCE on the Google trip", () => {
  const ANA_CLAIMS = { sub: "sub-ana", email: "ana@test.com", email_verified: true };
  const s256 = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

  const storedVerifier = async (state: string) => {
    const result = await client.query("SELECT value FROM verification WHERE identifier = $1", [state]);
    return JSON.parse(result.rows[0].value).codeVerifier as string;
  };

  test("the start redirect carries an S256 code challenge", async () => {
    const { location, codeChallenge } = await startGoogleLogin();
    const google = new URL(location);

    expect(google.searchParams.get("code_challenge_method")).toBe("S256");
    expect(codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test("the verifier stays on the server, in the state's verification row", async () => {
    const { response, state, codeChallenge } = await startGoogleLogin();
    const verifier = await storedVerifier(state);

    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier.length).toBeLessThanOrEqual(128);
    expect(s256(verifier)).toBe(codeChallenge);
    for (const cookie of response.headers.getSetCookie()) {
      expect(cookie).not.toContain(verifier);
    }
  });

  test("the token exchange sends the verifier of the challenge", async () => {
    await inviteUser(ANA_CLAIMS.email);
    const { state, codeChallenge, cookie } = await startGoogleLogin();

    const response = await googleCallback({ code: googleCode(ANA_CLAIMS, codeChallenge), state }, cookie);

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(extractSessionCookie(response)).toContain("better-auth.session_token=");
  });

  test("a code bound to another trip's challenge is refused with try_again", async () => {
    await inviteUser(ANA_CLAIMS.email);
    const tripA = await startGoogleLogin();
    const tripB = await startGoogleLogin();
    const codeOfB = googleCode(ANA_CLAIMS, tripB.codeChallenge);

    expectRefusal(await googleCallback({ code: codeOfB, state: tripA.state }, tripA.cookie), "try_again");
    expect(await counts()).toEqual({ users: 1, account: 0, session: 0 });

    const accepted = await googleCallback({ code: codeOfB, state: tripB.state }, tripB.cookie);
    expect(accepted.headers.get("location")).toBe(WEBAPP_URL);
  });

  test("a stored verifier that no longer matches the challenge is refused with try_again", async () => {
    const { state, codeChallenge, cookie } = await startGoogleLogin();
    const verifier = await storedVerifier(state);
    await client.query(
      "UPDATE verification SET value = jsonb_set(value::jsonb, '{codeVerifier}', to_jsonb($2::text))::text WHERE identifier = $1",
      [state, `${verifier.slice(0, -1)}${verifier.endsWith("a") ? "b" : "a"}`],
    );

    expectRefusal(await googleCallback({ code: googleCode(ANA_CLAIMS, codeChallenge), state }, cookie), "try_again");
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });
});

describe("Google tokens are not stored", () => {
  const ANA_CLAIMS = { sub: "sub-ana", email: ANA.email, email_verified: true };
  const NO_TOKENS = { access_token: null, refresh_token: null, id_token: null };

  const accountRow = async (providerId: string, email = ANA.email) => {
    const result = await client.query(
      "SELECT account.* FROM account JOIN users ON users.id = account.user_id WHERE users.email = $1 AND provider_id = $2",
      [email, providerId],
    );
    return result.rows[0];
  };

  const tokensOf = (row: Record<string, unknown>) => ({
    access_token: row.access_token,
    refresh_token: row.refresh_token,
    id_token: row.id_token,
  });

  test("a new Google sign-in stores no token", async () => {
    await inviteUser(ANA.email);
    const response = await signInWithGoogle(ANA_CLAIMS);
    const row = await accountRow("google");

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(row.account_id).toBe("sub-ana");
    expect(tokensOf(row)).toEqual(NO_TOKENS);
    const stored = JSON.stringify(row);
    expect(stored).not.toContain("fake-access-token");
    expect(stored).not.toContain("eyJ");
  });

  test("a repeat sign-in clears tokens stored in plain text", async () => {
    await inviteUser(ANA.email);
    await signInWithGoogle(ANA_CLAIMS);
    await client.query(
      "UPDATE account SET access_token = 'plain-access', refresh_token = 'plain-refresh', id_token = 'plain-id' WHERE provider_id = 'google'",
    );

    const response = await signInWithGoogle(ANA_CLAIMS);

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(tokensOf(await accountRow("google"))).toEqual(NO_TOKENS);
  });

  test("attaching Google to a password account stores no token and keeps the password", async () => {
    await registerAndActivate(ANA);
    const credentialBefore = await accountRow("credential");

    const response = await signInWithGoogle(ANA_CLAIMS);
    const credentialAfter = await accountRow("credential");

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(tokensOf(await accountRow("google"))).toEqual(NO_TOKENS);
    expect(credentialAfter.password).toBe(credentialBefore.password);
    expect(tokensOf(credentialAfter)).toEqual(NO_TOKENS);
    expect((await loginUser({ email: ANA.email, password: ANA.password })).status).toBe(200);
  });

  test("taking over an unactivated account stores no token", async () => {
    await createUser(ANA);

    const response = await signInWithGoogle(ANA_CLAIMS);

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(tokensOf(await accountRow("google"))).toEqual(NO_TOKENS);
  });
});

describe("GET /api/auth/callback/google", () => {
  test("an invited verified email gets its row, a Google account and a session", async () => {
    await inviteUser("ana@test.com");
    const invited = await userByEmail("ana@test.com");

    const response = await signInWithGoogle({
      sub: "sub-ana",
      email: "ana@test.com",
      email_verified: true,
      name: "Ana Souza",
    });
    const sessionCookie = response.headers.getSetCookie().find((cookie) => cookie.includes("session_token="));
    const user = await userByEmail("ana@test.com");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(sessionCookie?.toLowerCase()).toContain("samesite=strict");
    expect(await counts()).toEqual({ users: 1, account: 1, session: 1 });
    expect(user.id).toBe(invited.id);
    expect(user.username).toBe("ana");
    expect(user.username_confirmed_at).toBeNull();
    expect(user.email_verified).toBe(true);
    expect(user.permission).toEqual(["create:session:own", "create:pluggy_connection:own"]);
    expect(await accountsOf(user.id)).toEqual([{ provider_id: "google", account_id: "sub-ana" }]);
  });

  test("an uninvited verified email is refused with not_invited and writes nothing", async () => {
    const response = await signInWithGoogle({
      sub: "sub-ana",
      email: "ana@test.com",
      email_verified: true,
      name: "Ana Souza",
    });

    expectRefusal(response, "not_invited");
    expect(response.headers.get("location")).not.toContain("error_description");
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });

  test("another email than the invited one is refused, and the invited one then gets in", async () => {
    await inviteUser("ana@test.com");
    const invited = await userByEmail("ana@test.com");

    const refused = await signInWithGoogle({ sub: "sub-ana", email: "ana.silva@test.com", email_verified: true });

    expectRefusal(refused, "not_invited");
    expect(await counts()).toEqual({ users: 1, account: 0, session: 0 });
    expect(await userByEmail("ana@test.com")).toEqual(invited);
    expect(invited.email_verified).toBe(false);
    expect(await userByEmail("ana.silva@test.com")).toBeUndefined();

    const accepted = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: true });

    expect(accepted.status).toBe(302);
    expect(accepted.headers.get("location")).toBe(WEBAPP_URL);
    expect(extractSessionCookie(accepted)).toContain("better-auth.session_token=");
    expect(await counts()).toEqual({ users: 1, account: 1, session: 1 });
  });

  test("an invited Google sign-in sends no email", async () => {
    await inviteUser("ana@test.com");
    await deleteAllEmails();

    const response = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: true });

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(await listEmails()).toEqual([]);
  });

  test("an uninvited Google sign-in sends no email", async () => {
    await deleteAllEmails();

    const response = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: true });

    expectRefusal(response, "not_invited");
    expect(await listEmails()).toEqual([]);
  });

  test("an active account gets Google attached and keeps its password", async () => {
    await registerAndActivate(ANA);
    const before = await userByEmail(ANA.email);

    const response = await signInWithGoogle({ sub: "sub-ana", email: "ANA@test.com", email_verified: true });
    const after = await userByEmail(ANA.email);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(extractSessionCookie(response)).toContain("better-auth.session_token=");
    expect(after.username).toBe(before.username);
    expect(after.username_confirmed_at).toEqual(before.username_confirmed_at);
    expect(after.email_verified).toBe(true);
    expect(after.permission).toEqual(before.permission);
    expect(after.email).toBe(before.email);
    expect(await accountsOf(before.id)).toEqual([
      { provider_id: "credential", account_id: before.id },
      { provider_id: "google", account_id: "sub-ana" },
    ]);
    expect((await loginUser({ email: ANA.email, password: ANA.password })).status).toBe(200);
  });

  test("an unactivated account is taken over and its password stops working", async () => {
    await deleteAllEmails();
    await createUser(ANA);
    const before = await userByEmail(ANA.email);
    expect(before.email_verified).toBe(false);

    const response = await signInWithGoogle({ sub: "sub-ana", email: ANA.email, email_verified: true });
    const after = await userByEmail(ANA.email);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(await accountsOf(before.id)).toEqual([{ provider_id: "google", account_id: "sub-ana" }]);
    expect(after.email_verified).toBe(true);
    expect(after.username_confirmed_at).toBeNull();
    expect(after.permission).toEqual(["create:session:own", "create:pluggy_connection:own"]);
    expect(await count("session")).toBe(1);
    expect((await loginUser({ email: ANA.email, password: ANA.password })).status).toBe(401);
  });

  test("a takeover whose attach fails keeps the password deleted and the retry attaches", async () => {
    await createUser(ANA);
    const before = await userByEmail(ANA.email);
    await client.query(`
      CREATE FUNCTION refuse_google_account() RETURNS trigger AS $$
      BEGIN
        IF NEW.provider_id = 'google' THEN
          RAISE EXCEPTION 'forced failure';
        END IF;
        RETURN NEW;
      END
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse_google_account BEFORE INSERT ON account
      FOR EACH ROW EXECUTE FUNCTION refuse_google_account();
    `);

    const failed = await signInWithGoogle({ sub: "sub-ana", email: ANA.email, email_verified: true });
    const afterFailure = await userByEmail(ANA.email);

    expect(failed.headers.get("location")).toBe(loginError("try_again"));
    expect(await accountsOf(before.id)).toEqual([]);
    expect(afterFailure.email_verified).toBe(true);
    expect((await loginUser({ email: ANA.email, password: ANA.password })).status).toBe(401);

    await client.query("DROP TRIGGER refuse_google_account ON account");
    const retried = await signInWithGoogle({ sub: "sub-ana", email: ANA.email, email_verified: true });

    expect(retried.headers.get("location")).toBe(WEBAPP_URL);
    expect(await accountsOf(before.id)).toEqual([{ provider_id: "google", account_id: "sub-ana" }]);
  });

  test("the same sub signs in again without changing the user", async () => {
    await inviteUser("ana@test.com");
    await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: true });
    const before = await userByEmail("ana@test.com");

    const response = await signInWithGoogle({ sub: "sub-ana", email: "ana.new@test.com", email_verified: true });
    const after = await userByEmail("ana@test.com");

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(extractSessionCookie(response)).toContain("better-auth.session_token=");
    expect(after).toEqual(before);
    expect(await userByEmail("ana.new@test.com")).toBeUndefined();
    expect(await counts()).toEqual({ users: 1, account: 1, session: 2 });
  });

  test("an unverified unknown email is refused with email_not_verified", async () => {
    const response = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: false });

    expectRefusal(response, "email_not_verified");
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });

  test("an unverified email of an active account is refused with email_not_verified", async () => {
    await registerAndActivate(ANA);
    const before = await counts();

    const response = await signInWithGoogle({ sub: "sub-ana", email: ANA.email, email_verified: false });

    expectRefusal(response, "email_not_verified");
    expect(await counts()).toEqual(before);
  });

  test("a return without email is refused with email_not_verified", async () => {
    const response = await signInWithGoogle({ sub: "sub-ana", email_verified: true });

    expectRefusal(response, "email_not_verified");
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });

  test("consent denied ends on access_denied", async () => {
    const { state, cookie } = await startGoogleLogin();

    const response = await googleCallback({ error: "access_denied", state }, cookie);

    expectRefusal(response, "access_denied");
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });

  test("an invalid state ends on try_again", async () => {
    await inviteUser("ana@test.com");
    const code = googleCode({ sub: "sub-ana", email: "ana@test.com", email_verified: true });

    const forgedStart = await startGoogleLogin();
    expectRefusal(await googleCallback({ code, state: "forged-state" }, forgedStart.cookie), "try_again");

    const cookielessStart = await startGoogleLogin();
    expectRefusal(await googleCallback({ code, state: cookielessStart.state }), "try_again");

    expect(await counts()).toEqual({ users: 1, account: 0, session: 0 });

    const reusedStart = await startGoogleLogin();
    const first = await googleCallback({ code, state: reusedStart.state }, reusedStart.cookie);
    expect(first.headers.get("location")).toBe(WEBAPP_URL);
    expectRefusal(await googleCallback({ code, state: reusedStart.state }, reusedStart.cookie), "try_again");
    expect(await counts()).toEqual({ users: 1, account: 1, session: 1 });
  });

  test("an expired state ends on try_again", async () => {
    await inviteUser("ana@test.com");
    const code = googleCode({ sub: "sub-ana", email: "ana@test.com", email_verified: true });
    const age = (seconds: number) =>
      client.query("UPDATE verification SET created_at = now() - make_interval(secs => $1)", [seconds]);

    const stale = await startGoogleLogin();
    expect(stale.response.headers.getSetCookie().find((c) => c.startsWith("better-auth.state="))).toContain(
      "Max-Age=300",
    );
    await age(301);
    expectRefusal(await googleCallback({ code, state: stale.state }, stale.cookie), "try_again");
    expect(await counts()).toEqual({ users: 1, account: 0, session: 0 });

    const fresh = await startGoogleLogin();
    await age(290);
    const accepted = await googleCallback({ code, state: fresh.state }, fresh.cookie);
    expect(accepted.headers.get("location")).toBe(WEBAPP_URL);
  });

  test("a second Google identity on the same email is refused with account_conflict", async () => {
    await inviteUser("ana@test.com");
    await signInWithGoogle({ sub: "sub-a", email: "ana@test.com", email_verified: true });
    const user = await userByEmail("ana@test.com");

    const response = await signInWithGoogle({ sub: "sub-b", email: "ana@test.com", email_verified: true });

    expectRefusal(response, "account_conflict");
    expect(await accountsOf(user.id)).toEqual([{ provider_id: "google", account_id: "sub-a" }]);
    expect(await counts()).toEqual({ users: 1, account: 1, session: 1 });
  });

  test("two simultaneous first returns of an invited email keep one user with one Google account", async () => {
    await inviteUser("ana@test.com");
    const invited = await userByEmail("ana@test.com");
    const claims = { sub: "sub-ana", email: "ana@test.com", email_verified: true };
    const [first, second] = await Promise.all([signInWithGoogle(claims), signInWithGoogle(claims)]);
    const locations = [first.headers.get("location"), second.headers.get("location")];

    expect(await count("users")).toBe(1);
    expect(await accountsOf(invited.id)).toEqual([{ provider_id: "google", account_id: "sub-ana" }]);
    expect(locations).toContain(WEBAPP_URL);
    for (const location of locations) {
      expect([WEBAPP_URL, loginError("try_again")]).toContain(location);
    }
  });

  test("two simultaneous first returns of an uninvited email create no user", async () => {
    const claims = { sub: "sub-ana", email: "ana@test.com", email_verified: true };
    const responses = await Promise.all([signInWithGoogle(claims), signInWithGoogle(claims)]);

    for (const response of responses) {
      expectRefusal(response, "not_invited");
    }
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });

  test("any other failure ends on try_again", async () => {
    const empty = await googleCallback({});
    const { state, cookie } = await startGoogleLogin();
    const refusedCode = await googleCallback({ code: "not-a-google-code", state }, cookie);

    for (const response of [empty, refusedCode]) {
      expectRefusal(response, "try_again");
      expect(response.headers.get("location")).not.toContain("/api/auth/error");
      expect(response.headers.get("location")).not.toContain("error_description");
    }
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });

  test("no other Better Auth route is mounted", async () => {
    const requests: [string, string][] = [
      ["POST", "/api/auth/sign-in/social"],
      ["GET", "/api/auth/get-session"],
      ["POST", "/api/auth/callback/google"],
    ];

    for (const [method, path] of requests) {
      const response = await fetch(`${process.env.BASE_URL}${path}`, { method, redirect: "manual" });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ message: "Not found" });
    }
  });

  test("account is unique on provider and account id", async () => {
    const users = await client.query(
      "INSERT INTO users (username, email) VALUES ('one', 'one@test.com'), ('two', 'two@test.com') RETURNING id",
    );
    const insert = "INSERT INTO account (account_id, provider_id, user_id) VALUES ('sub-x', 'google', $1)";
    await client.query(insert, [users.rows[0].id]);

    await expect(client.query(insert, [users.rows[1].id])).rejects.toMatchObject({ code: "23505" });
  });

  test("a stored email in another case gets Google attached, not a second user", async () => {
    await cleanDatabase(client);
    await applyMigrationsBefore("lowercase-user-emails");
    const seeded = await client.query(
      "INSERT INTO users (username, email, email_verified, permission) VALUES ('anasouza', 'Ana@Test.com', TRUE, '{create:session:own}') RETURNING id",
    );
    await applyMigrations();

    const response = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: true });

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect(await count("users")).toBe(1);
    expect((await userByEmail("ana@test.com")).username).toBe("anasouza");
    expect(await accountsOf(seeded.rows[0].id)).toEqual([{ provider_id: "google", account_id: "sub-ana" }]);
  });

  test("users email is unique whatever its case", async () => {
    await client.query("INSERT INTO users (username, email) VALUES ('one', 'one@test.com')");

    await expect(
      client.query("INSERT INTO users (username, email) VALUES ('two', 'ONE@test.com')"),
    ).rejects.toMatchObject({ code: "23505" });
  });

  test("a takeover whose user update fails changes nothing", async () => {
    await createUser(ANA);
    const before = await userByEmail(ANA.email);
    await client.query(`
      CREATE FUNCTION refuse_user_update() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'forced failure';
      END
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse_user_update BEFORE UPDATE ON users
      FOR EACH ROW EXECUTE FUNCTION refuse_user_update();
    `);

    const response = await signInWithGoogle({ sub: "sub-ana", email: ANA.email, email_verified: true });
    await client.query("DROP TRIGGER refuse_user_update ON users");
    const after = await userByEmail(ANA.email);

    expectRefusal(response, "try_again");
    expect(await accountsOf(before.id)).toEqual([{ provider_id: "credential", account_id: before.id }]);
    expect(after).toEqual(before);
    expect(await count("session")).toBe(0);
  });

  test("an active account with no permission gets the session permission on attach", async () => {
    await registerAndActivate(ANA);
    await client.query("UPDATE users SET permission = '{}' WHERE email = $1", [ANA.email]);

    const response = await signInWithGoogle({ sub: "sub-ana", email: ANA.email, email_verified: true });

    expect(response.headers.get("location")).toBe(WEBAPP_URL);
    expect((await userByEmail(ANA.email)).permission).toEqual(["create:session:own", "create:pluggy_connection:own"]);
  });

  test("callback path variants and HEAD answer 404", async () => {
    const { state, cookie } = await startGoogleLogin();
    const code = googleCode({ sub: "sub-ana", email: "ana@test.com", email_verified: true });
    const query = new URLSearchParams({ code, state }).toString();
    const requests: [string, string][] = [
      ["GET", "/api/auth/callback/Google"],
      ["GET", "/api/auth/callback/google/"],
      ["HEAD", "/api/auth/callback/google"],
    ];

    for (const [method, path] of requests) {
      const response = await fetch(`${process.env.BASE_URL}${path}?${query}`, {
        method,
        redirect: "manual",
        headers: { Cookie: cookie },
      });
      expect(response.status).toBe(404);
    }
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
  });
});

describe("Better Auth creates no users row", () => {
  test("the library's own email sign-up, called in its process, writes nothing", async () => {
    await deleteAllEmails();

    const result = await runAuthProbe<{ email: string }>("signUpEmail");

    expect(result.email).toBe("probe@test.com");
    expect(await counts()).toEqual({ users: 0, account: 0, session: 0 });
    expect(await listEmails()).toEqual([]);
  });
});
