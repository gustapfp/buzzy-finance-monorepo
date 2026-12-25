import { randomUUID } from "node:crypto";
import { accountsPage, newAccount } from "../pluggy/probeClient";
import { callApi, pluggyFakeRequests } from "../utils";
import {
  CREDENTIALS_REFUSED,
  DOWN,
  SECRET_EXPIRED,
  SECRET_REFUSED,
  UNREACHABLE,
  World,
  add,
  brokenAfterTheSecret,
  connectionOf,
  expectNoPieceOf,
  itemAnswer,
  jsonOf,
  newCredentials,
  remove,
  save,
} from "./support";

const NOTHING_SAVED = { client_id: null, attention_reason: null, items: [] };

const world = new World();

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(() => world.reset());

const putBody = async (cookie: string, body: unknown) =>
  await jsonOf(await callApi("PUT", "/pluggy-connection", { cookie, body }));

describe("PUT /api/v1/pluggy-connection", () => {
  test("C1 a first save answers 200 with what GET gives", async () => {
    const credentials = newCredentials();
    world.pluggyAccepts(credentials);

    const saved = await jsonOf(await save(world.ana, credentials));

    expect(saved).toEqual({
      status: 200,
      body: { client_id: credentials.clientId, attention_reason: null, items: [] },
    });
    expect(await connectionOf(world.ana)).toEqual(saved);
  });

  test("C6 an invalid body names its fields and saves nothing", async () => {
    const { clientId: client_id, clientSecret: client_secret } = newCredentials();
    for (const [body, fields] of [
      [{ client_id: "abc", client_secret }, ["client_id"]],
      [{ client_id, client_secret: "" }, ["client_secret"]],
      [{ client_id, client_secret: " \n " }, ["client_secret"]],
      [{ client_id, client_secret: 42 }, ["client_secret"]],
      [{ client_id, client_secret: "x".repeat(513) }, ["client_secret"]],
      [{ client_id: "abc", client_secret: "" }, ["client_id", "client_secret"]],
      [undefined, ["client_id", "client_secret"]],
    ] as [unknown, string[]][]) {
      const answer = await putBody(world.ana.cookie, body);

      expect(answer).toMatchObject({ status: 422, body: { name: "validation_error", status_code: 422 } });
      expect(String(answer.body.message).match(/client_\w+/g)).toEqual(fields);
      expect(answer.body.message).not.toContain("These fields are not valid");
    }
    expect(pluggyFakeRequests()).toEqual([]);
    expect(await world.count("pluggy_connections")).toBe(0);
  });

  test("C7 a secret of 512 characters after trimming is accepted", async () => {
    for (const around of ["", " "]) {
      const credentials = { ...newCredentials(), clientSecret: "x".repeat(512) };
      world.pluggyAccepts(credentials);

      const response = await save(world.ana, {
        ...credentials,
        clientSecret: `${around}${credentials.clientSecret}${around}`,
      });

      expect(response.status).toBe(200);
    }
  });

  test("C8 a pair Pluggy refuses is a 422 and is not stored", async () => {
    for (const refused of [SECRET_REFUSED, SECRET_EXPIRED]) {
      const credentials = newCredentials();
      world.pluggyAnswersAuth(credentials, refused);

      const answer = await jsonOf(await save(world.ana, credentials));

      expect(answer).toMatchObject({ status: 422, body: CREDENTIALS_REFUSED });
      expect(await world.count("pluggy_connections")).toBe(0);
      expect(await world.count("notifications")).toBe(0);
    }
  });

  test("C10 a save Pluggy does not answer is a 503 and stores nothing", async () => {
    const credentials = newCredentials();
    world.pluggyAnswersAuth(credentials, DOWN);

    expect(await jsonOf(await save(world.ana, credentials))).toMatchObject({ status: 503, body: UNREACHABLE });
    expect(await world.count("pluggy_connections")).toBe(0);

    await world.connect(world.ana);
    const before = await world.connectionRow(world.ana);
    expect((await save(world.ana, credentials)).status).toBe(503);
    expect(await world.connectionRow(world.ana)).toEqual(before);
  });

  test("C11 without the permission a save is 403 before the body is read", async () => {
    const credentials = newCredentials();
    world.pluggyAccepts(credentials);

    const valid = await jsonOf(await save(world.carla, credentials));
    const invalid = await putBody(world.carla.cookie, { client_id: "abc" });

    for (const answer of [valid, invalid]) {
      expect(answer).toMatchObject({ status: 403, body: { name: "forbidden", status_code: 403 } });
    }
    expect(pluggyFakeRequests()).toEqual([]);
    expect(await world.count("pluggy_connections")).toBe(0);
  });

  test("C12 a permission taken away reaches a living session", async () => {
    const credentials = await world.connect(world.ana);
    await world.setPermissions(world.ana, ["create:session:own"]);

    expect((await save(world.ana, credentials)).status).toBe(403);
  });

  test("C13 a save over a connection replaces the pair and clears its reason", async () => {
    await world.connect(world.ana);
    for (const reason of ["secret_expired", "secret_refused"]) {
      await world.updateConnection(world.ana, "attention_reason", reason);
      await world.updateConnection(world.ana, "failing_since", "2026-01-02");
      await world.updateConnection(world.ana, "secret_saved_at", "2026-01-02T00:00:00Z");
      const before = await world.connectionRow(world.ana);
      const startedAt = Date.now();

      const credentials = await world.connect(world.ana);

      const after = await world.connectionRow(world.ana);
      expect(after).toMatchObject({
        id: before.id,
        client_id: credentials.clientId,
        attention_reason: null,
        failing_since: null,
      });
      expect(after.client_secret).not.toBe(before.client_secret);
      expect(Math.abs(after.secret_saved_at.getTime() - startedAt)).toBeLessThan(5000);
    }
  });
});

describe("GET /api/v1/pluggy-connection", () => {
  test("C30 GET before anything was saved is 200 and empty", async () => {
    for (const person of [world.ana, world.carla]) {
      expect(await connectionOf(person)).toEqual({ status: 200, body: NOTHING_SAVED });
    }
    expect(pluggyFakeRequests()).toEqual([]);
  });
});

describe("credentials beside banks", () => {
  test("C31 GET lists the banks not removed, oldest first, with four fields each", async () => {
    const credentials = await world.connect(world.ana);
    const banks = [];
    for (let added = 0; added < 3; added += 1) {
      banks.push(await world.addBank(world.ana, credentials));
    }
    expect((await remove(world.ana, String(banks[1]?.id))).status).toBe(204);
    world.publish();

    const { status, body } = await connectionOf(world.ana);

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["attention_reason", "client_id", "items"]);
    const items = body.items as Record<string, unknown>[];
    expect(items.map(({ id }) => id)).toEqual([banks[0]?.id, banks[2]?.id]);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(["attention_reason", "consent_expires_at", "id", "pluggy_item_id"]);
    }
    expect(pluggyFakeRequests()).toEqual([]);
  });

  test("C4 no body of any answer holds the secret or the API key", async () => {
    const credentials = newCredentials();
    const { clientId: client_id, clientSecret: client_secret, apiKey } = credentials;
    const { cookie } = world.ana;
    const account = newAccount("CHECKING_ACCOUNT");
    const [first, copy] = [randomUUID(), randomUUID()];
    const expectClean = async (response: Response, status: number, name?: string) => {
      const text = await response.text();
      expect({ status: response.status, name: response.ok ? undefined : JSON.parse(text).name }).toEqual({
        status,
        name,
      });
      expect(text).not.toContain(client_secret);
      expectNoPieceOf(client_secret, text);
      expect(text).not.toContain(apiKey);
    };
    const put = async (body: unknown) => await callApi("PUT", "/pluggy-connection", { cookie, body });

    await expectClean(await put({ client_id: "abc", client_secret }), 422, "validation_error");
    const broken = await put(brokenAfterTheSecret(credentials));
    expect(broken.status).toBe(400);
    expectNoPieceOf(client_secret, await broken.text());
    await expectClean(await save(world.carla, credentials), 403, "forbidden");
    await expectClean(await add(world.ana, first), 409, "pluggy_not_connected");
    await expectClean(await put({ client_id, client_secret }), 422, "pluggy_credentials_refused");

    world.pluggyAccepts(credentials);
    world.pluggyHasItem(credentials, first, itemAnswer("UPDATED"), accountsPage([account]));
    world.pluggyHasItem(credentials, copy, itemAnswer("UPDATED"), accountsPage([account]));
    await expectClean(await put({ client_id, client_secret }), 200);
    await expectClean(await callApi("GET", "/pluggy-connection", { cookie }), 200);
    await expectClean(await add(world.ana, first), 201);
    await expectClean(await add(world.ana, first), 200);
    await expectClean(await add(world.ana, copy), 409, "pluggy_bank_repeated");
    await expectClean(await add(world.ana, randomUUID()), 422, "pluggy_item_unknown");

    world.pluggyAnswersAuth(credentials, DOWN);
    await expectClean(await put({ client_id, client_secret }), 503, "pluggy_unreachable");
    world.pluggyAnswersAuth(credentials, SECRET_REFUSED);
    await expectClean(await add(world.ana, first), 422, "pluggy_credentials_refused");
  });

  test("C5 an add authenticates with the saved pair", async () => {
    const stored = await world.connect(world.ana);
    await world.addBank(world.ana, stored);
    const { clientId, clientSecret } = stored;

    const auth = pluggyFakeRequests().filter(({ path }) => path === "/auth");
    expect(auth.map(({ method, body }) => [method, JSON.parse(body ?? "")])).toEqual([
      ["POST", { clientId, clientSecret }],
    ]);
  });

  test("C9 a refused save keeps the stored pair", async () => {
    const stored = await world.connect(world.ana);
    const before = await world.connectionRow(world.ana);

    expect((await save(world.ana, newCredentials())).status).toBe(422);
    expect(await world.connectionRow(world.ana)).toEqual(before);

    const { status } = await world.addBank(world.ana, stored);
    expect(status).toBe(201);
    expect(JSON.parse(pluggyFakeRequests()[0]?.body ?? "")).toEqual({
      clientId: stored.clientId,
      clientSecret: stored.clientSecret,
    });
  });

  test("C14 a different client id leaves both banks as they were", async () => {
    const first = await world.connect(world.ana);
    const healthy = await world.addBank(world.ana, first);
    const needy = await world.addBank(world.ana, first, { item: itemAnswer("WAITING_USER_INPUT") });
    const before = await world.bankRows(world.ana);

    const second = await world.connect(world.ana);

    expect(await world.bankRows(world.ana)).toEqual(before);
    expect((await connectionOf(world.ana)).body).toMatchObject({
      client_id: second.clientId,
      items: [
        { id: healthy.id, attention_reason: null },
        { id: needy.id, attention_reason: "bank_needs_person" },
      ],
    });
  });

  test("C32 bob never sees ana's bank", async () => {
    await world.addBank(world.ana, await world.connect(world.ana));
    const { clientId } = await world.connect(world.bob);

    expect((await connectionOf(world.bob)).body).toEqual({ client_id: clientId, attention_reason: null, items: [] });
  });
});
