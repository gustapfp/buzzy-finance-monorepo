import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  activateUser,
  activationTokenFromEmail,
  applyMigrations,
  cleanDatabase,
  confirmUsername,
  deleteAllEmails,
  extractSessionCookie,
  getLastEmail,
  inviteUser,
  ISO_TIMESTAMP,
  listEmails,
  loginUser,
  NOT_FOUND_BODY,
  NOT_INVITED_BODY,
  registerAndActivate,
  runAuthProbe,
  signInWithGoogle,
  signUp,
  UNAUTHORIZED_BODY,
} from "../utils";

const PASSWORD = "SecurePass!123";

const refusedFields = (fields: string) => ({
  name: "validation_error",
  message: `These fields are not valid: ${fields}`,
  action: "Fix the provided fields and try again.",
  status_code: 422,
});

let client: Client;

const count = async (table: "users" | "account" | "session") => {
  const result = await client.query(`SELECT count(*)::int AS total FROM ${table}`, []);
  return result.rows[0].total as number;
};

const rowOf = async (email: string) => {
  const result = await client.query(
    `SELECT id, username, email, email_verified, username_confirmed_at, permission, created_at, updated_at
     FROM users WHERE LOWER(email) = LOWER($1)`,
    [email],
  );
  return result.rows[0];
};

const accountsOf = async (email: string) => {
  const result = await client.query(
    `SELECT account.account_id, account.provider_id, account.password
     FROM account JOIN users ON users.id = account.user_id
     WHERE LOWER(users.email) = LOWER($1)
     ORDER BY account.provider_id`,
    [email],
  );
  return result.rows;
};

const storedState = async (email: string) => ({
  row: await rowOf(email),
  accounts: await accountsOf(email),
  counts: { users: await count("users"), account: await count("account"), session: await count("session") },
});

beforeAll(async () => {
  await waitForServices();
  client = createClient();
  await client.connect();
});

beforeEach(async () => {
  await cleanDatabase(client);
  await applyMigrations();
  await deleteAllEmails();
});

afterAll(async () => {
  await client.end();
});

describe("POST /api/v1/user completes a pending invitation", () => {
  test("an invitation in another case is completed on the same row, with a credential account and one email", async () => {
    expect((await inviteUser("Ana@Test.com")).status).toBe(201);
    const invitation = await rowOf("ana@test.com");

    const response = await signUp({ username: "anasouza", email: "ANA@test.com", password: PASSWORD });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      username: "anasouza",
      created_at: expect.stringMatching(ISO_TIMESTAMP),
      updated_at: expect.stringMatching(ISO_TIMESTAMP),
    });
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(await count("users")).toBe(1);
    const row = await rowOf("ana@test.com");
    expect(row.id).toBe(invitation.id);
    expect(row.username).toBe("anasouza");
    expect(row.email).toBe("ana@test.com");
    expect(row.email_verified).toBe(false);
    expect(row.username_confirmed_at).toBeInstanceOf(Date);
    expect(row.permission).toEqual([]);
    const accounts = await accountsOf("ana@test.com");
    expect(accounts).toHaveLength(1);
    expect(accounts[0].provider_id).toBe("credential");
    expect(accounts[0].account_id).toBe(row.id);
    expect(typeof accounts[0].password).toBe("string");
    expect(accounts[0].password).not.toContain(PASSWORD);
    expect(await count("session")).toBe(0);

    const emails = await listEmails();
    expect(emails).toHaveLength(1);
    const email = await getLastEmail();
    expect(email.recipients).toEqual(["<ana@test.com>"]);
    const token = activationTokenFromEmail(email.text);
    expect(email.text).toContain(`${process.env.WEBAPP_URL}/register/activate?token=${encodeURIComponent(token)}`);
  });

  test("a typed username equal to the invitation's generated one is accepted", async () => {
    const invited = await inviteUser("ana@test.com");
    expect(await invited.json()).toEqual({ username: "ana", email: "ana@test.com" });

    const response = await signUp({ username: "ana", email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(201);
    expect(((await response.json()) as { username: string }).username).toBe("ana");
    expect((await rowOf("ana@test.com")).username).toBe("ana");
  });

  test("a username of 30 characters is accepted", async () => {
    await inviteUser("ana@test.com");
    const username = "a".repeat(30);

    const response = await signUp({ username, email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(201);
    expect((await rowOf("ana@test.com")).username).toBe(username);
  });

  test("the activation link works and the typed password then logs in", async () => {
    await inviteUser("ana@test.com");
    expect((await signUp({ username: "anasouza", email: "ana@test.com", password: PASSWORD })).status).toBe(201);
    const token = activationTokenFromEmail((await getLastEmail()).text);

    expect((await activateUser(token)).status).toBe(200);
    expect((await rowOf("ana@test.com")).permission).toEqual(["create:session:own", "create:pluggy_connection:own"]);
    const login = await loginUser({ email: "ana@test.com", password: PASSWORD });

    expect(login.status).toBe(200);
    expect(extractSessionCookie(login)).toMatch(/^better-auth\.session_token=/);
  });
});

describe("POST /api/v1/user refuses what is not a pending invitation", () => {
  test("an email with no row is refused with 403 and nothing is written", async () => {
    const response = await signUp({ username: "anasouza", email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(NOT_INVITED_BODY);
    expect({ users: await count("users"), account: await count("account") }).toEqual({ users: 0, account: 0 });
    expect(await listEmails()).toHaveLength(0);
  });

  test("a second sign-up for the same invitation is refused and keeps the first password", async () => {
    await inviteUser("ana@test.com");
    expect((await signUp({ username: "anasouza", email: "ana@test.com", password: PASSWORD })).status).toBe(201);
    await deleteAllEmails();
    const before = await storedState("ana@test.com");

    const response = await signUp({ username: "other", email: "ana@test.com", password: "Another!123" });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("email"));
    expect(await storedState("ana@test.com")).toEqual(before);
    expect(await listEmails()).toHaveLength(0);
  });

  test("the email of an active account is refused", async () => {
    await registerAndActivate({ username: "anasouza", email: "ana@test.com", password: PASSWORD });
    await deleteAllEmails();
    const before = await storedState("ana@test.com");

    const response = await signUp({ username: "other", email: "ana@test.com", password: "Another!123" });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("email"));
    expect(await storedState("ana@test.com")).toEqual(before);
    expect(await listEmails()).toHaveLength(0);
  });

  test("an invitation taken over by a Google return is refused and gets no credential account", async () => {
    await inviteUser("ana@test.com");
    expect((await signInWithGoogle({ sub: "google-ana", email: "ana@test.com", email_verified: true })).status).toBe(
      302,
    );
    const before = await storedState("ana@test.com");
    expect(before.accounts.map((account: { provider_id: string }) => account.provider_id)).toEqual(["google"]);

    const response = await signUp({ username: "other", email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("email"));
    expect(await storedState("ana@test.com")).toEqual(before);
    expect(await listEmails()).toHaveLength(0);
  });

  test("the email of a Google-only account with a confirmed username is refused", async () => {
    await inviteUser("ana@test.com");
    const google = await signInWithGoogle({ sub: "google-ana", email: "ana@test.com", email_verified: true });
    expect((await confirmUsername({ username: "anagoogle" }, extractSessionCookie(google))).status).toBe(200);
    const before = await storedState("ana@test.com");

    const response = await signUp({ username: "other", email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("email"));
    const after = await storedState("ana@test.com");
    expect(after.row).toEqual(before.row);
    expect(after.accounts).toEqual(before.accounts);
    expect(after.counts.users).toBe(before.counts.users);
    expect(after.counts.account).toBe(before.counts.account);
    expect(await listEmails()).toHaveLength(0);
  });
});

describe("POST /api/v1/user checks the username and the password in order", () => {
  test.each([
    ["shorter than 8 characters", "Short!1"],
    ["longer than 128 characters", "a".repeat(129)],
    ["missing", undefined],
    ["not a string", 12345678],
  ])("a password %s is refused with 422 password and the invitation stays pending", async (_name, password) => {
    await inviteUser("ana@test.com");
    const before = await storedState("ana@test.com");

    const response = await signUp({ username: "anasouza", email: "ana@test.com", password });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("password"));
    expect(await storedState("ana@test.com")).toEqual(before);
    expect(await listEmails()).toHaveLength(0);
  });

  test("a bad password is refused before the missing invitation", async () => {
    const response = await signUp({ username: "anasouza", email: "ana@test.com", password: "short" });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("password"));
    expect(await count("users")).toBe(0);
  });

  test.each([
    ["taken by another row", "bob"],
    ["invalid", ""],
  ])("the missing invitation is refused before a username %s", async (_name, username) => {
    await registerAndActivate({ username: "bob", email: "bob@test.com", password: PASSWORD });
    await deleteAllEmails();

    const response = await signUp({ username, email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(NOT_INVITED_BODY);
    expect(await count("users")).toBe(1);
    expect(await listEmails()).toHaveLength(0);
  });

  test.each([
    ["taken by another row in another case", "BOB"],
    ["empty", ""],
    ["31 characters long", "a".repeat(31)],
    ["not a string", 5],
    ["missing", undefined],
  ])("a username %s is refused with 422 username and the invitation stays pending", async (_name, username) => {
    await registerAndActivate({ username: "bob", email: "bob@test.com", password: PASSWORD });
    await inviteUser("ana@test.com");
    await deleteAllEmails();
    const before = await storedState("ana@test.com");

    const response = await signUp({ username, email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("username"));
    expect(await storedState("ana@test.com")).toEqual(before);
    expect(await listEmails()).toHaveLength(0);
  });

  test("an email that is not pending and a taken username are refused together", async () => {
    await registerAndActivate({ username: "bob", email: "bob@test.com", password: PASSWORD });
    await registerAndActivate({ username: "anasouza", email: "ana@test.com", password: PASSWORD });
    await deleteAllEmails();
    const before = await storedState("ana@test.com");

    const response = await signUp({ username: "Bob", email: "ana@test.com", password: PASSWORD });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(refusedFields("email,username"));
    expect(await storedState("ana@test.com")).toEqual(before);
    expect(await listEmails()).toHaveLength(0);
  });
});

describe("POST /api/v1/user under concurrent sign-ups", () => {
  test.each([2, 5])("%i sign-ups for one invitation at once give one 201, one account and one email", async (n) => {
    await inviteUser("ana@test.com");

    const responses = await Promise.all(
      Array.from({ length: n }, (_, index) =>
        signUp({ username: `racer${index}`, email: "ana@test.com", password: `${PASSWORD}${index}` }),
      ),
    );
    const bodies = (await Promise.all(responses.map((response) => response.json()))) as { username?: string }[];

    expect(responses.map((response) => response.status).sort()).toEqual([201, ...Array(n - 1).fill(422)]);
    bodies
      .filter((_, index) => responses[index]?.status === 422)
      .forEach((body) => expect(body).toEqual(refusedFields("email")));
    const winner = bodies[responses.findIndex((response) => response.status === 201)];
    expect((await rowOf("ana@test.com")).username).toBe(winner?.username);
    const accounts = await accountsOf("ana@test.com");
    expect(accounts.map((account: { provider_id: string }) => account.provider_id)).toEqual(["credential"]);
    expect(await count("users")).toBe(1);
    expect(await listEmails()).toHaveLength(1);
  });
});

describe("POST /api/v1/user outside NODE_ENV=local", () => {
  type ProbeAnswer = { status: number; body: unknown };
  type SignUpProbe = Record<"valid" | "shortPassword" | "empty" | "getUser" | "patchUser", ProbeAnswer>;

  test.each([
    ["production", "production"],
    ["unset", undefined],
  ])("with NODE_ENV %s sign-up answers 404 and writes nothing", async (_name, nodeEnv) => {
    await inviteUser("probe@test.com");
    const before = await storedState("probe@test.com");

    const probe = await runAuthProbe<SignUpProbe>("signUp", { NODE_ENV: nodeEnv, POSTGRES_SSL: "false" });

    expect(probe.valid).toEqual({ status: 404, body: NOT_FOUND_BODY });
    expect(probe.shortPassword).toEqual({ status: 404, body: NOT_FOUND_BODY });
    expect(probe.empty).toEqual({ status: 404, body: NOT_FOUND_BODY });
    expect(probe.getUser).toEqual({ status: 401, body: UNAUTHORIZED_BODY });
    expect(probe.patchUser).toEqual({ status: 401, body: UNAUTHORIZED_BODY });
    expect(await storedState("probe@test.com")).toEqual(before);
    expect((await rowOf("probe@test.com")).username_confirmed_at).toBeNull();
    expect(await listEmails()).toHaveLength(0);
  });

  test("with NODE_ENV local the same probe completes the invitation", async () => {
    await inviteUser("probe@test.com");

    const probe = await runAuthProbe<SignUpProbe>("signUp", { NODE_ENV: "local" });

    expect(probe.valid.status).toBe(201);
    expect(probe.shortPassword).toEqual({ status: 422, body: refusedFields("password") });
    expect(probe.empty).toEqual({ status: 422, body: refusedFields("password") });
    expect(await accountsOf("probe@test.com")).toHaveLength(1);
  });
});
