import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import {
  applyMigrations,
  cleanDatabase,
  EMAIL_REFUSED_BODY,
  inviteUser,
  NOT_INVITED_BODY,
  signInNewPerson,
  signUp,
  TestPerson,
} from "../utils";

let client: Client;
let alice: TestPerson;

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
  alice = await signInNewPerson(client, "alice");
});

describe("error bodies", () => {
  test("the routes that already exist keep their English error bodies", async () => {
    const emailInUse = await signUp({ username: "other", email: alice.email, password: "SecurePass!123" });
    expect(emailInUse.status).toBe(422);
    expect(await emailInUse.text()).toBe(JSON.stringify(EMAIL_REFUSED_BODY));

    const notInvited = await signUp({ username: "other", email: "not-an-email", password: "SecurePass!123" });
    expect(notInvited.status).toBe(403);
    expect(await notInvited.text()).toBe(JSON.stringify(NOT_INVITED_BODY));

    const invitation = await inviteUser("not-an-email");
    expect(invitation.status).toBe(422);
    expect(await invitation.text()).toBe(JSON.stringify(EMAIL_REFUSED_BODY));
  });
});
