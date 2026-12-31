import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  applyMigrations,
  cleanDatabase,
  confirmUsername,
  createUser,
  extractSessionCookie,
  getCurrentUser,
  GoogleClaims,
  inviteUser,
  ISO_TIMESTAMP,
  loginUser,
  registerAndActivate,
  signInWithGoogle,
  UNAUTHORIZED_BODY,
} from "../utils";

type CurrentUser = { username: string; username_confirmed_at: string | null };

let client: Client;

const googleUser = async (claims: GoogleClaims) => {
  if (claims.email !== undefined) {
    await inviteUser(claims.email);
  }
  const response = await signInWithGoogle({ email_verified: true, ...claims });
  expect(response.headers.get("location")).toBe(process.env.WEBAPP_URL);
  return extractSessionCookie(response);
};

const currentUser = async (cookie: string): Promise<CurrentUser> => {
  const response = await getCurrentUser(cookie);
  return ((await response.json()) as { user: CurrentUser }).user;
};

const expectUsernameValidationError = async (response: Response) => {
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({
    name: "validation_error",
    message: expect.stringContaining("username"),
  });
};

const untilAStatementWaitsForALock = async () => {
  for (let attempt = 0; attempt < 250; attempt += 1) {
    const waiting = await client.query("SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'");
    if (waiting.rows.length > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("no statement waited for a lock");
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

describe("PATCH /api/v1/user", () => {
  test("confirming the generated username in another case stores it as sent", async () => {
    const cookie = await googleUser({ sub: "sub-g", email: "gustavo.pereira@test.com" });

    const response = await confirmUsername({ username: "GustavoPereira" }, cookie);
    const body = (await response.json()) as CurrentUser;

    expect(response.status).toBe(200);
    expect(body).toEqual({
      username: "GustavoPereira",
      email: "gustavo.pereira@test.com",
      permission: ["create:session:own", "create:pluggy_connection:own"],
      username_confirmed_at: expect.stringMatching(ISO_TIMESTAMP),
      updated_at: expect.stringMatching(ISO_TIMESTAMP),
    });
    expect(await currentUser(cookie)).toMatchObject({
      username: "GustavoPereira",
      username_confirmed_at: body.username_confirmed_at,
    });
  });

  test("an unconfirmed user can change to a free username", async () => {
    const cookie = await googleUser({ sub: "sub-g", email: "gustavo.pereira@test.com" });

    const response = await confirmUsername({ username: "guga" }, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      username: "guga",
      username_confirmed_at: expect.stringMatching(ISO_TIMESTAMP),
    });
    expect((await currentUser(cookie)).username).toBe("guga");
  });

  test("a username taken by another user is refused with 422", async () => {
    await registerAndActivate({ username: "takenname", email: "taken@test.com", password: "SecurePass!123" });
    const cookie = await googleUser({ sub: "sub-g", email: "gustavo.pereira@test.com" });

    await expectUsernameValidationError(await confirmUsername({ username: "TakenName" }, cookie));
    expect(await currentUser(cookie)).toMatchObject({ username: "gustavopereira", username_confirmed_at: null });
  });

  test("a username another request commits first is refused with 422, not 503", async () => {
    const cookie = await googleUser({ sub: "sub-g", email: "gustavo.pereira@test.com" });
    await inviteUser("other@test.com");
    const rival = createClient();
    await rival.connect();
    try {
      // Uncommitted, so the request's own check does not see it and its UPDATE waits on the unique index.
      await rival.query("BEGIN");
      await rival.query("UPDATE users SET username = 'wanted' WHERE email = 'other@test.com'");
      const pending = confirmUsername({ username: "wanted" }, cookie);
      await untilAStatementWaitsForALock();
      await rival.query("COMMIT");

      await expectUsernameValidationError(await pending);
    } finally {
      await rival.end();
    }
  });

  test("username must be a string of 1 to 30 characters", async () => {
    const cookie = await googleUser({ sub: "sub-g", email: "gustavo.pereira@test.com" });

    for (const body of [{ username: "" }, { username: "a".repeat(31) }, {}, { username: 7 }]) {
      await expectUsernameValidationError(await confirmUsername(body, cookie));
      expect(await currentUser(cookie)).toMatchObject({ username: "gustavopereira", username_confirmed_at: null });
    }

    const thirty = "b".repeat(30);
    const response = await confirmUsername({ username: thirty }, cookie);
    expect(response.status).toBe(200);
    expect(((await response.json()) as CurrentUser).username).toBe(thirty);
  });

  test("an already confirmed username is refused with 409", async () => {
    await registerAndActivate({ username: "bia", email: "bia@test.com", password: "SecurePass!123" });
    const passwordCookie = extractSessionCookie(await loginUser({ email: "bia@test.com", password: "SecurePass!123" }));
    const googleCookie = await googleUser({ sub: "sub-g", email: "gustavo.pereira@test.com" });
    expect((await confirmUsername({ username: "gustavo" }, googleCookie)).status).toBe(200);

    for (const [cookie, username] of [
      [passwordCookie, "bia"],
      [googleCookie, "gustavo"],
    ] as const) {
      const before = await currentUser(cookie);
      const response = await confirmUsername({ username: "renamed" }, cookie);

      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ name: "conflict_error", status_code: 409 });
      expect(await currentUser(cookie)).toEqual(before);
      expect(before.username).toBe(username);
    }
  });

  test("confirming without a session is refused with 401", async () => {
    const response = await confirmUsername({ username: "guga" });
    const getResponse = await getCurrentUser();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(UNAUTHORIZED_BODY);
    expect(await getResponse.json()).toEqual(UNAUTHORIZED_BODY);
  });

  test("the confirmation response leaks no id or password", async () => {
    const cookie = await googleUser({ sub: "sub-g", email: "gustavo.pereira@test.com" });

    const body = await (await confirmUsername({ username: "guga" }, cookie)).json();

    expect(body).not.toHaveProperty("id");
    expect(body).not.toHaveProperty("password");
  });

  test("a taken-over account can confirm its username", async () => {
    await createUser({ username: "anasouza", email: "ana@test.com", password: "SecurePass!123" });
    const cookie = await googleUser({ sub: "sub-ana", email: "ana@test.com" });
    expect((await currentUser(cookie)).username_confirmed_at).toBeNull();

    const response = await confirmUsername({ username: "anasouza" }, cookie);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      username: "anasouza",
      username_confirmed_at: expect.stringMatching(ISO_TIMESTAMP),
    });
  });
});
