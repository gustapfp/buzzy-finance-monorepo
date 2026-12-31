import { Client } from "pg";
import type { UserGetCurrentResponseBody } from "api/v1/users/types";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  UNAUTHORIZED_BODY,
  applyMigrations,
  cleanDatabase,
  deleteAllEmails,
  extractSessionCookie,
  getCurrentUser,
  inviteUser,
  listEmails,
  loginUser,
  resendActivation,
  signInWithGoogle,
} from "../utils";

const WEBAPP_URL = process.env.WEBAPP_URL ?? "";
const RESEND_BODY = { message: "If an unactivated account exists for that email, a new link was sent." };

let client: Client;

const count = async (table: "users" | "account" | "session") => {
  const result = await client.query(`SELECT count(*)::int AS total FROM ${table}`, []);
  return result.rows[0].total as number;
};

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
  await deleteAllEmails();
});

describe("the invited person's first Google return takes over the invitation (criterion 11)", () => {
  test.each(["ana@test.com", "ANA@TEST.COM"])(
    "invited as Ana@Test.com, Google returning %s signs in on the same row",
    async (googleEmail) => {
      expect((await inviteUser("Ana@Test.com")).status).toBe(201);
      const invited = await userByEmail("ana@test.com");

      const response = await signInWithGoogle({ sub: "sub-ana", email: googleEmail, email_verified: true });

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(WEBAPP_URL);
      const cookie = extractSessionCookie(response);
      expect(cookie).toContain("better-auth.session_token=");
      expect(await count("users")).toBe(1);
      const user = await userByEmail("ana@test.com");
      expect(user.id).toBe(invited.id);
      expect(user.username).toBe("ana");
      expect(user.email_verified).toBe(true);
      expect(user.username_confirmed_at).toBeNull();
      expect(user.permission).toEqual(["create:session:own", "create:pluggy_connection:own"]);
      expect(await accountsOf(user.id)).toEqual([{ provider_id: "google", account_id: "sub-ana" }]);

      const me = await getCurrentUser(cookie);
      expect(me.status).toBe(200);
      const body = (await me.json()) as UserGetCurrentResponseBody;
      expect(body.user.username).toBe("ana");
      expect(body.user.username_confirmed_at).toBeNull();
    },
  );
});

describe("an unverified Google email leaves the invitation pending (criterion 12)", () => {
  test("the return lands on email_not_verified with no cookie and writes nothing", async () => {
    await inviteUser("ana@test.com");
    const before = await userByEmail("ana@test.com");

    const response = await signInWithGoogle({ sub: "sub-ana", email: "ana@test.com", email_verified: false });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${WEBAPP_URL}/login?error=email_not_verified`);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await userByEmail("ana@test.com")).toEqual(before);
    expect(await accountsOf(before.id)).toEqual([]);
    expect(await count("session")).toBe(0);
  });
});

describe("a pending invitation gets no activation email (criterion 13)", () => {
  test("the resend answers 200 as for any email, sends nothing and leaves the row as it was", async () => {
    await inviteUser("ana@test.com");
    const before = await userByEmail("ana@test.com");

    const response = await resendActivation("ana@test.com");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(RESEND_BODY);
    expect(await listEmails()).toEqual([]);
    expect(await userByEmail("ana@test.com")).toEqual(before);
  });
});

describe("a pending invitation cannot log in with a password (criterion 14)", () => {
  test("any password answers 401 with no cookie and no email", async () => {
    await inviteUser("ana@test.com");

    const response = await loginUser({ email: "ana@test.com", password: "AnyPassword!123" });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(UNAUTHORIZED_BODY);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await listEmails()).toEqual([]);
    expect(await count("session")).toBe(0);
  });
});
