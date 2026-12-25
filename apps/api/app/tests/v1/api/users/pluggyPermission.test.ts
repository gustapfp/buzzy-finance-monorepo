import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  applyMigrations,
  applyMigrationsBefore,
  callApi,
  cleanDatabase,
  confirmUsername,
  createUser,
  extractSessionCookie,
  getCurrentUser,
  getUserByUsername,
  inviteUser,
  registerAndActivate,
  signInWithGoogle,
} from "../utils";

const BOTH = ["create:session:own", "create:pluggy_connection:own"];
const ANA = { username: "ana", email: "ana@test.com", password: "SecurePass!123" };
const ANA_ON_GOOGLE = { sub: "sub-ana", email: ANA.email, email_verified: true };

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

const permissionOf = async (username: string): Promise<string[]> => {
  const { rows } = await client.query("SELECT permission FROM users WHERE username = $1", [username]);
  return rows[0].permission;
};

describe("every way in grants both permissions", () => {
  beforeEach(applyMigrations);

  test("C15 activation by link grants both permissions", async () => {
    await registerAndActivate(ANA);

    expect(await permissionOf("ana")).toEqual(BOTH);
  });

  test("C15 a first Google sign-in grants both permissions", async () => {
    await inviteUser(ANA.email);
    await signInWithGoogle(ANA_ON_GOOGLE);

    expect(await permissionOf("ana")).toEqual(BOTH);
  });

  test("C15 a Google takeover of an unactivated account grants both permissions", async () => {
    await createUser(ANA);
    expect(await permissionOf("ana")).toEqual([]);
    await signInWithGoogle(ANA_ON_GOOGLE);

    expect(await permissionOf("ana")).toEqual(BOTH);
  });

  test("C15 a Google attach to a verified row with no permission grants both permissions", async () => {
    await registerAndActivate(ANA);
    await client.query("UPDATE users SET permission = '{}'");
    await signInWithGoogle(ANA_ON_GOOGLE);

    expect(await permissionOf("ana")).toEqual(BOTH);
  });
});

test("C16 the migration appends the permission once and only beside create:session:own", async () => {
  await applyMigrationsBefore("grant-pluggy-connection-permission");
  for (const [username, permission] of [
    ["one", ["create:session:own"]],
    ["none", []],
    ["both", BOTH],
  ]) {
    await client.query("INSERT INTO users (username, email, permission) VALUES ($1, $2, $3)", [
      username,
      `${String(username)}@test.com`,
      permission,
    ]);
  }
  const rowOf = async (username: string) =>
    (await client.query("SELECT * FROM users WHERE username = $1", [username])).rows[0];
  const [none, both] = [await rowOf("none"), await rowOf("both")];

  await applyMigrations();

  expect(await permissionOf("one")).toEqual(BOTH);
  expect(await rowOf("none")).toEqual(none);
  expect(await rowOf("both")).toEqual(both);
});

test("C17 the four user answers list both permissions in order", async () => {
  await applyMigrations();
  await inviteUser(ANA.email);
  const cookie = extractSessionCookie(await signInWithGoogle(ANA_ON_GOOGLE));
  const permissionIn = async (response: Response) => {
    expect(response.status).toBe(200);
    const body = (await response.json()) as { permission?: string[]; user?: { permission: string[] } };
    return body.user?.permission ?? body.permission;
  };

  expect(await permissionIn(await getCurrentUser(cookie))).toEqual(BOTH);
  expect(await permissionIn(await getUserByUsername("ana", cookie))).toEqual(BOTH);
  expect(await permissionIn(await confirmUsername({ username: "ana" }, cookie))).toEqual(BOTH);

  await registerAndActivate({ username: "bia", email: "bia@test.com", password: ANA.password });
  const login = await callApi("POST", "/session/login", { body: { email: "bia@test.com", password: ANA.password } });
  expect(login.status).toBe(200);
  expect(await login.json()).toEqual({});
  expect(await permissionIn(await getCurrentUser(extractSessionCookie(login)))).toEqual(BOTH);
});
