import { randomUUID } from "node:crypto";
import { accountsPage, newAccount } from "../pluggy/probeClient";
import { UNAUTHORIZED_BODY, callApi, pluggyFakeRequests } from "../utils";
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

describe("the eight routes together", () => {
  const routes = (bankId: string = randomUUID(), notificationId: string = randomUUID()) =>
    [
      ["PUT", "/pluggy-connection"],
      ["GET", "/pluggy-connection"],
      ["DELETE", "/pluggy-connection"],
      ["POST", "/pluggy-connection/items"],
      ["DELETE", `/pluggy-connection/items/${bankId}`],
      ["DELETE", "/data"],
      ["GET", "/notifications"],
      ["PATCH", `/notifications/${notificationId}`],
    ] as const;

  const everyRow = async () => {
    const tables: Record<string, unknown[]> = {};
    for (const table of ["pluggy_connections", "pluggy_items", "pluggy_item_accounts", "notifications"]) {
      tables[table] = (await world.client.query(`SELECT * FROM ${table}`)).rows;
    }
    return tables;
  };

  test("C33 all eight routes answer 401 without a session", async () => {
    const credentials = await world.connect(world.ana);
    const { id } = await world.addBank(world.ana, credentials, { item: itemAnswer("WAITING_USER_INPUT") });
    const before = await everyRow();
    const [notification] = before.notifications as { id: string }[];
    world.publish();
    const bodies: Record<string, unknown> = {
      PUT: { client_id: credentials.clientId, client_secret: credentials.clientSecret },
      POST: { item_id: randomUUID() },
      PATCH: { read: true },
    };

    for (const [method, path] of routes(id, notification?.id)) {
      const answer = await jsonOf(await callApi(method, path, { body: bodies[method] }));
      expect({ method, path, ...answer }).toEqual({ method, path, status: 401, body: UNAUTHORIZED_BODY });
    }

    expect(pluggyFakeRequests()).toEqual([]);
    expect(await everyRow()).toEqual(before);
  });

  test("C34 a method that is not listed answers 405", async () => {
    const { cookie } = world.ana;
    const listed = new Map<string, string[]>();
    for (const [method, path] of routes()) {
      listed.set(path, [...(listed.get(path) ?? []), method]);
    }
    expect(listed.size).toBe(6);

    for (const [path, methods] of listed) {
      for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((name) => !methods.includes(name))) {
        const { status } = await callApi(method, path, { cookie });
        expect({ method, path, status }).toEqual({ method, path, status: 405 });
      }
    }
  });

  test("C126 the refusals speak the Portuguese of Surface", async () => {
    const { cookie } = world.ana;
    const person = { cookie };
    const carla = { cookie: world.carla.cookie };
    const { clientId: client_id, clientSecret: client_secret } = newCredentials();
    const forbidden = "Sua conta não tem permissão para conectar bancos";
    const refused = async (
      [method, path]: readonly [string, string],
      options: { cookie: string; body?: unknown },
      status: number,
      message: string,
    ) => {
      const answer = await jsonOf(await callApi(method, path, options));
      expect({ status: answer.status, message: answer.body.message }).toEqual({ status, message });
      expect(answer.body.action).toMatch(/\S/);
      expect(answer.body.action).not.toMatch(/\b(the|your|please|again|support|check)\b/i);
    };
    const put = ["PUT", "/pluggy-connection"] as const;
    const post = ["POST", "/pluggy-connection/items"] as const;

    await refused(put, { ...person, body: {} }, 422, "Estes campos não são válidos: client_id, client_secret");
    await refused(put, { ...person, body: { client_id } }, 422, "Estes campos não são válidos: client_secret");
    await refused(put, { ...person, body: { client_secret } }, 422, "Estes campos não são válidos: client_id");
    await refused(post, { ...person, body: {} }, 422, "Estes campos não são válidos: item_id");
    await refused(["PATCH", `/notifications/${randomUUID()}`], person, 422, "Estes campos não são válidos: read");
    await refused(put, carla, 403, forbidden);
    await refused(post, carla, 403, forbidden);
    await refused(["DELETE", `/pluggy-connection/items/${randomUUID()}`], person, 404, "Não encontramos esse banco");
    await refused(
      ["PATCH", `/notifications/${randomUUID()}`],
      { ...person, body: { read: true } },
      404,
      "Não encontramos essa notificação",
    );

    const item = { ...person, body: { item_id: randomUUID() } };
    const pair = { ...person, body: { client_id, client_secret } };
    await refused(post, item, 409, "Salve o client id e o client secret antes de adicionar um banco");
    await refused(put, pair, 422, CREDENTIALS_REFUSED.message);
    const credentials = await world.connect(world.ana);
    const unknown = `Não encontramos o item ${item.body.item_id} no seu MeuPluggy. Confira o id no Passport`;
    await refused(post, item, 422, unknown);
    const accounts = [newAccount("CHECKING_ACCOUNT")];
    await world.addBank(world.ana, credentials, { accounts });
    world.pluggyHasItem(credentials, item.body.item_id, itemAnswer("UPDATED"), accountsPage(accounts));
    await refused(post, item, 409, "Esse banco já está conectado");
    world.pluggyAnswersAuth(credentials, DOWN);
    await refused(post, item, 503, UNREACHABLE.message);
  });

  test("C63 the whole slice sends Pluggy only a sign-in and two reads", async () => {
    const { cookie } = world.ana;
    const credentials = newCredentials();
    const [first, copy, needy] = [randomUUID(), randomUUID(), randomUUID()];
    const [shared, other] = [newAccount("CHECKING_ACCOUNT"), newAccount("SAVINGS_ACCOUNT")];
    const pages = [accountsPage([shared], { totalPages: 2 }), accountsPage([other], { page: 2, totalPages: 2 })];
    world.pluggyAccepts(credentials);
    world.pluggyHasItem(credentials, first, itemAnswer("UPDATED"), pages);
    world.pluggyHasItem(credentials, copy, itemAnswer("UPDATED"), accountsPage([shared]));
    world.pluggyHasItem(credentials, needy, itemAnswer("WAITING_USER_INPUT"));

    let seen = 0;
    const visited = new Set<string>();
    const step = async (method: string, path: string, status: number, sent: string[], body?: unknown) => {
      const response = await callApi(method, path, { cookie, body });
      expect({ method, path, status: response.status }).toEqual({ method, path, status });
      const requests = pluggyFakeRequests().map((request) => `${request.method} ${request.path}`);
      expect({ method, path, sent: requests.slice(seen) }).toEqual({ method, path, sent });
      seen = requests.length;
      visited.add(`${method} ${path}`);
      return status === 204 ? undefined : await response.json();
    };
    const pair = { client_id: credentials.clientId, client_secret: credentials.clientSecret };
    const items = "/pluggy-connection/items";

    await step("PUT", "/pluggy-connection", 200, ["POST /auth"], pair);
    const added = await step(
      "POST",
      items,
      201,
      ["POST /auth", `GET /items/${first}`, `GET /accounts?itemId=${first}`, `GET /accounts?itemId=${first}&page=2`],
      { item_id: first },
    );
    const { id } = added as { id: string };
    await step(
      "POST",
      items,
      409,
      ["POST /auth", `GET /items/${copy}`, `GET /accounts?itemId=${copy}`, `GET /items/${first}`],
      { item_id: copy },
    );
    await step("POST", items, 201, ["POST /auth", `GET /items/${needy}`], { item_id: needy });
    await step("GET", "/pluggy-connection", 200, []);
    const [notification] = (await step("GET", "/notifications", 200, [])) as { id: string }[];
    await step("PATCH", `/notifications/${notification?.id}`, 200, [], { read: true });
    await step("DELETE", `${items}/${id}`, 204, []);
    await step("DELETE", "/pluggy-connection", 204, []);
    await step("DELETE", "/data", 204, []);
    expect([...visited].sort()).toEqual(
      routes(id, notification?.id)
        .map(([method, path]) => `${method} ${path}`)
        .sort(),
    );
  });
});
