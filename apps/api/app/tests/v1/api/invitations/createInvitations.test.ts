import { Client } from "pg";
import type { InvitationCreateResponseBody } from "api/v1/invitations/types";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  EMAIL_REFUSED_BODY,
  NOT_FOUND_BODY,
  applyMigrations,
  cleanDatabase,
  deleteAllEmails,
  inviteUser,
  listEmails,
  registerAndActivate,
  sendInvitation,
  signInWithGoogle,
} from "../utils";

const METHOD_NOT_ALLOWED_BODY = {
  name: "method_not_allowed",
  message: "Method not allowed.",
  action: "Please, check the docs or contact the support to use the right method.",
  status_code: 405,
};

let client: Client;

const count = async (table: "users" | "account" | "session") => {
  const result = await client.query(`SELECT count(*)::int AS total FROM ${table}`, []);
  return result.rows[0].total as number;
};

const counts = async () => ({
  users: await count("users"),
  account: await count("account"),
  session: await count("session"),
});

const rowsByEmail = async (email: string) => {
  const result = await client.query("SELECT * FROM users WHERE LOWER(email) = LOWER($1)", [email]);
  return result.rows;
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

describe("POST /api/v1/invitations creates a pending invitation (criterion 5)", () => {
  test("a new email gets 201 with exactly username and email, and a pending row with nothing else", async () => {
    const response = await inviteUser("Ana.Silva+promo@Gmail.com");

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ username: "anasilva", email: "ana.silva+promo@gmail.com" });
    const rows = await rowsByEmail("ana.silva+promo@gmail.com");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      username: "anasilva",
      email: "ana.silva+promo@gmail.com",
      email_verified: false,
      username_confirmed_at: null,
      permission: [],
    });
    expect(await counts()).toEqual({ users: 1, account: 0, session: 0 });
    expect(await listEmails()).toEqual([]);
  });

  test("the username follows the email rule", async () => {
    await inviteUser("Ana.Silva+promo@Gmail.com");
    const second = await inviteUser("ana.silva@test.com");
    const longLocalPart = "abcdefghij".repeat(4);
    const long = await inviteUser(`${longLocalPart}@test.com`);
    const empty = await inviteUser("+x@test.com");

    expect(await second.json()).toEqual({ username: "anasilva2", email: "ana.silva@test.com" });
    expect(await long.json()).toEqual({ username: longLocalPart.slice(0, 30), email: `${longLocalPart}@test.com` });
    expect(await empty.json()).toEqual({ username: "user", email: "+x@test.com" });
  });

  test("two invitations at once whose emails share a local part both get 201, as ana and ana2", async () => {
    const responses = await Promise.all([inviteUser("ana@a.com"), inviteUser("ana@b.com")]);

    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const bodies = (await Promise.all(responses.map((response) => response.json()))) as InvitationCreateResponseBody[];
    expect(bodies.map((body) => body.username).sort()).toEqual(["ana", "ana2"]);
    expect(await count("users")).toBe(2);
  });

  test("five invitations at once whose emails share a local part each get their own username, never a 500", async () => {
    const domains = ["a.com", "b.com", "c.com", "d.com", "e.com"];

    const responses = await Promise.all(domains.map((domain) => inviteUser(`ana@${domain}`)));

    expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201, 201]);
    const bodies = (await Promise.all(responses.map((response) => response.json()))) as InvitationCreateResponseBody[];
    expect(bodies.map((body) => body.username).sort()).toEqual(["ana", "ana2", "ana3", "ana4", "ana5"]);
  });
});

describe("an email that already has a row is refused (criterion 6)", () => {
  test("inviting the same email twice answers 201 then 422 and leaves the row as it was", async () => {
    expect((await inviteUser("ana@test.com")).status).toBe(201);
    const [before] = await rowsByEmail("ana@test.com");

    const again = await inviteUser("ana@test.com");
    const otherCase = await inviteUser("ANA@test.com");

    expect(again.status).toBe(422);
    expect(await again.json()).toEqual(EMAIL_REFUSED_BODY);
    expect(otherCase.status).toBe(422);
    expect(await otherCase.json()).toEqual(EMAIL_REFUSED_BODY);
    const after = await rowsByEmail("ana@test.com");
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(before);
  });

  test("the email of an active password account is refused", async () => {
    await registerAndActivate({ username: "anasouza", email: "ana@test.com", password: "SecurePass!123" });
    const [before] = await rowsByEmail("ana@test.com");
    const countsBefore = await counts();

    const response = await inviteUser("Ana@Test.com");

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(EMAIL_REFUSED_BODY);
    expect(await counts()).toEqual(countsBefore);
    expect((await rowsByEmail("ana@test.com"))[0]).toEqual(before);
  });

  test("the email of a Google-only account is refused", async () => {
    await inviteUser("bia@test.com");
    await signInWithGoogle({ sub: "sub-bia", email: "bia@test.com", email_verified: true });
    const [before] = await rowsByEmail("bia@test.com");
    const countsBefore = await counts();

    const response = await inviteUser("bia@test.com");

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(EMAIL_REFUSED_BODY);
    expect(await counts()).toEqual(countsBefore);
    expect((await rowsByEmail("bia@test.com"))[0]).toEqual(before);
  });

  test("two invitations of the same new email at once give one 201 and one 422, and one row", async () => {
    const responses = await Promise.all([inviteUser("ana@test.com"), inviteUser("ana@test.com")]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 422]);
    const refused = responses.find((response) => response.status === 422);
    expect(await refused?.json()).toEqual(EMAIL_REFUSED_BODY);
    expect(await rowsByEmail("ana@test.com")).toHaveLength(1);
    expect(await count("users")).toBe(1);
  });
});

describe("an invalid email is refused (criterion 7)", () => {
  const invalidBodies: [string, unknown][] = [
    ["an empty body", {}],
    ["no body at all", undefined],
    ["a number", { email: 5 }],
    ["no @", { email: "not-an-email" }],
    ["a leading space", { email: " ana@test.com" }],
    ["82 characters", { email: `${"a".repeat(73)}@test.com` }],
  ];

  test.each(invalidBodies)("%s answers 422 for email and creates no row", async (_label, body) => {
    const response = await sendInvitation(body);

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual(EMAIL_REFUSED_BODY);
    expect(await count("users")).toBe(0);
  });

  test("an email of exactly 80 characters is accepted", async () => {
    const email = `${"a".repeat(71)}@test.com`;

    const response = await inviteUser(email);

    expect(email).toHaveLength(80);
    expect(response.status).toBe(201);
  });
});

describe("a request that did not come straight from the API's machine gets 404 (criterion 8)", () => {
  const forwardingHeaders: [string, Record<string, string>][] = [
    ["X-Forwarded-For: 127.0.0.1", { "X-Forwarded-For": "127.0.0.1" }],
    ["X-Forwarded-Host: localhost:3000", { "X-Forwarded-Host": "localhost:3000" }],
    ["Via: 2.0 Caddy", { Via: "2.0 Caddy" }],
    ["Forwarded: for=1.2.3.4", { Forwarded: "for=1.2.3.4" }],
  ];

  test.each(forwardingHeaders)("a valid new email with %s answers 404 and creates no row", async (_label, headers) => {
    const response = await sendInvitation({ email: "ana@test.com" }, { headers });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_FOUND_BODY);
    expect(await count("users")).toBe(0);
  });

  test("GET with X-Forwarded-For answers 404, not 405", async () => {
    const response = await sendInvitation(undefined, { method: "GET", headers: { "X-Forwarded-For": "1.2.3.4" } });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_FOUND_BODY);
  });

  test("an invalid body through a proxy answers 404, not 422: the body is never read", async () => {
    const response = await sendInvitation({ email: 5 }, { headers: { "X-Forwarded-For": "1.2.3.4" } });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_FOUND_BODY);
  });

  test("a body that is not JSON through a proxy answers 404, not the parser's 400", async () => {
    const response = await fetch(`${process.env.BASE_URL}/api/v1/invitations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "1.2.3.4" },
      body: "{not json",
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_FOUND_BODY);
  });

  test("the same email sent directly afterwards answers 201", async () => {
    await sendInvitation({ email: "ana@test.com" }, { headers: { "X-Forwarded-For": "127.0.0.1" } });

    const response = await inviteUser("ana@test.com");

    expect(response.status).toBe(201);
    expect(await count("users")).toBe(1);
  });
});

describe("another method on a direct request gets 405 (criterion 9)", () => {
  test.each(["GET", "PUT", "PATCH", "DELETE"])("%s answers 405 with the method_not_allowed body", async (method) => {
    const response = await sendInvitation({ email: "ana@test.com" }, { method });

    expect(response.status).toBe(405);
    expect(await response.json()).toEqual(METHOD_NOT_ALLOWED_BODY);
    expect(await count("users")).toBe(0);
  });
});
