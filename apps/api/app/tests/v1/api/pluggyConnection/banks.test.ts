import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { API_ROOT, accountsPage, newAccount } from "../pluggy/probeClient";
import { callApi, pluggyFakeRequests } from "../utils";
import {
  CREDENTIALS_REFUSED,
  DOWN,
  SECRET_EXPIRED,
  SECRET_REFUSED,
  UNREACHABLE,
  World,
  BOTH_PERMISSIONS,
  add,
  connectionOf,
  disconnect,
  itemAnswer,
  jsonOf,
  newCredentials,
  refusal,
  remove,
  save,
} from "./support";
import type { Credentials } from "./support";

const BANK_FIELDS = ["attention_reason", "consent_expires_at", "id", "pluggy_item_id"];
const NEEDS_PERSON = itemAnswer("WAITING_USER_INPUT");
const NEEDY_ITEMS = [
  [NEEDS_PERSON, "bank_needs_person"],
  [itemAnswer("LOGIN_ERROR", { executionStatus: "USER_AUTHORIZATION_EXPIRED" }), "authorization_expired"],
  [itemAnswer("LOGIN_ERROR", { executionStatus: "USER_AUTHORIZATION_REVOKED" }), "authorization_revoked"],
] as const;

const world = new World();
let credentials: Credentials;

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  credentials = await world.connect(world.ana);
});

const failingDay = async (id: unknown) => {
  const { rows } = await world.client.query("SELECT failing_since::text AS day FROM pluggy_items WHERE id = $1", [id]);
  return rows[0].day as string | null;
};

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

const accountReads = () => pluggyFakeRequests().filter(({ path }) => path.startsWith("/accounts"));

describe("POST /api/v1/pluggy-connection/items", () => {
  test("C37 a healthy bank answers 201 with its four fields", async () => {
    for (const consentExpiresAt of ["9999-12-31T23:59:59.999Z", null]) {
      const itemId = randomUUID();
      world.pluggyHasItem(credentials, itemId, itemAnswer("UPDATED", { consentExpiresAt }));

      const { status, body } = await jsonOf(await add(world.ana, itemId));

      expect(status).toBe(201);
      expect(Object.keys(body).sort()).toEqual(BANK_FIELDS);
      expect(body).toMatchObject({
        pluggy_item_id: itemId,
        attention_reason: null,
        consent_expires_at: consentExpiresAt,
      });
      expect(body.id).not.toBe(itemId);
      expect((await connectionOf(world.ana)).body.items).toContainEqual(body);
    }
  });

  test("a consent that ends past the year 9999 in UTC is kept", async () => {
    const itemId = randomUUID();
    const consentExpiresAt = "9999-12-31T23:59:59.999-03:00";
    world.pluggyHasItem(credentials, itemId, itemAnswer("UPDATED", { consentExpiresAt }));

    expect(await jsonOf(await add(world.ana, itemId))).toMatchObject({
      status: 201,
      body: { consent_expires_at: "+010000-01-01T02:59:59.999Z" },
    });
  });

  test("C38 a bank that needs the person is saved with its reason", async () => {
    for (const [answer, reason] of NEEDY_ITEMS) {
      const itemId = randomUUID();
      world.pluggyHasItem(credentials, itemId, answer);

      const { status, body } = await jsonOf(await add(world.ana, itemId));

      expect({ status, reason: body.attention_reason }).toEqual({ status: 201, reason });
      expect((await connectionOf(world.ana)).body.items).toContainEqual(body);
    }
  });

  test("C39 a bank Pluggy is still reading is saved without a reason", async () => {
    const itemId = randomUUID();
    world.pluggyHasItem(credentials, itemId, itemAnswer("UPDATING"));

    const before = today();
    const { status, body } = await jsonOf(await add(world.ana, itemId));

    expect({ status, reason: body.attention_reason }).toEqual({ status: 201, reason: null });
    expect([before, today()]).toContain(await failingDay(body.id));
  });

  test("C40 an unknown item is a 422 that names it", async () => {
    await world.addBank(world.ana, credentials);
    const before = await world.bankRows(world.ana);
    const itemId = randomUUID();

    const answer = await jsonOf(await add(world.ana, itemId));

    expect(answer).toMatchObject({
      status: 422,
      body: {
        name: "pluggy_item_unknown",
        message: `Não encontramos o item ${itemId} no seu MeuPluggy. Confira o id no Passport`,
      },
    });
    expect(await world.bankRows(world.ana)).toEqual(before);
  });

  test("C41 an item id that is not a UUID is a 422", async () => {
    for (const body of [{ item_id: "abc" }, {}, { item_id: 42 }]) {
      const { cookie } = world.ana;
      const answer = await jsonOf(await callApi("POST", "/pluggy-connection/items", { cookie, body }));

      expect(answer).toMatchObject({ status: 422, body: { name: "validation_error" } });
      expect(answer.body.message).toContain("item_id");
    }
    expect(pluggyFakeRequests()).toEqual([]);
  });

  test("C42 an add Pluggy does not answer in full is a 503 and saves nothing", async () => {
    const itemId = randomUUID();
    const page = accountsPage([newAccount("CHECKING_ACCOUNT")], { totalPages: 2 });
    const healthy = itemAnswer("UPDATED");
    const cases = [
      () => world.pluggyHasItem(credentials, itemId, DOWN),
      () => world.pluggyHasItem(credentials, itemId, healthy, DOWN),
      () => world.pluggyHasItem(credentials, itemId, healthy, [page, DOWN]),
      () => world.pluggyAnswersAuth(credentials, DOWN),
    ];
    for (const prepare of cases) {
      prepare();

      expect(await jsonOf(await add(world.ana, itemId))).toMatchObject({ status: 503, body: UNREACHABLE });
      expect(await world.count("pluggy_items")).toBe(0);
      expect(await world.count("pluggy_item_accounts")).toBe(0);
    }
  });

  test("C128 an item whose accounts Pluggy does not know is a 422 that saves nothing", async () => {
    await world.addBank(world.ana, credentials);
    const before = await world.bankRows(world.ana);
    const itemId = randomUUID();
    world.pluggyHasItem(credentials, itemId, itemAnswer("UPDATED"), refusal(404, "ITEM_NOT_FOUND"));

    expect(await jsonOf(await add(world.ana, itemId))).toMatchObject({
      status: 422,
      body: {
        name: "pluggy_item_unknown",
        message: `Não encontramos o item ${itemId} no seu MeuPluggy. Confira o id no Passport`,
      },
    });
    expect(await world.bankRows(world.ana)).toEqual(before);
  });

  test("C43 an add without credentials is a 409", async () => {
    await world.connect(world.bob);
    await world.client.query(
      "UPDATE pluggy_connections SET client_id = NULL, client_secret = NULL, secret_saved_at = NULL WHERE user_id = $1",
      [world.bob.id],
    );
    await world.setPermissions(world.carla, ["create:session:own", "create:pluggy_connection:own"]);

    for (const person of [world.carla, world.bob]) {
      expect(await jsonOf(await add(person, randomUUID()))).toMatchObject({
        status: 409,
        body: {
          name: "pluggy_not_connected",
          message: "Salve o client id e o client secret antes de adicionar um banco",
        },
      });
    }
    expect(pluggyFakeRequests()).toEqual([]);
  });

  test("C44 a stored secret that expired is a 422 and marks the connection", async () => {
    world.pluggyAnswersAuth(credentials, SECRET_EXPIRED);

    expect(await jsonOf(await add(world.ana, randomUUID()))).toMatchObject({ status: 422, body: CREDENTIALS_REFUSED });

    expect((await connectionOf(world.ana)).body).toMatchObject({ attention_reason: "secret_expired", items: [] });
    expect(await world.count("pluggy_items")).toBe(0);
  });

  test("C45 a stored secret refused twice stores no reason", async () => {
    world.pluggyAnswersAuth(credentials, SECRET_REFUSED);
    for (let round = 0; round < 2; round += 1) {
      expect(await jsonOf(await add(world.ana, randomUUID()))).toMatchObject({
        status: 422,
        body: CREDENTIALS_REFUSED,
      });
    }
    expect((await connectionOf(world.ana)).body.attention_reason).toBeNull();
    expect(await world.count("notifications")).toBe(0);

    world.pluggyAccepts(credentials);
    const itemId = randomUUID();
    world.pluggyHasItem(credentials, itemId, itemAnswer("UPDATED"));
    expect((await add(world.ana, itemId)).status).toBe(201);
  });

  test("C46 adding the same item again refreshes one row", async () => {
    const { itemId, id } = await world.addBank(world.ana, credentials);
    const consentExpiresAt = "2099-01-01T03:00:00.000Z";

    for (const [answer, attention_reason, consent_expires_at] of [
      [itemAnswer("WAITING_USER_INPUT", { consentExpiresAt }), "bank_needs_person", consentExpiresAt],
      [itemAnswer("UPDATED"), null, null],
    ] as const) {
      world.pluggyHasItem(credentials, itemId, answer);

      expect(await jsonOf(await add(world.ana, itemId))).toEqual({
        status: 200,
        body: { id, pluggy_item_id: itemId, attention_reason, consent_expires_at },
      });
      expect(accountReads()).toEqual([]);
      expect(await world.count("pluggy_items")).toBe(1);
    }
  });

  test("C47 a second add that fails leaves the row unchanged", async () => {
    const { itemId } = await world.addBank(world.ana, credentials);
    const before = await world.bankRows(world.ana);

    for (const [answer, status] of [
      [refusal(404, "ITEM_NOT_FOUND"), 422],
      [DOWN, 503],
    ] as const) {
      world.pluggyHasItem(credentials, itemId, answer);

      expect((await add(world.ana, itemId)).status).toBe(status);
      expect(await world.bankRows(world.ana)).toEqual(before);
    }
  });

  test("C48 the same item added twice at once is one row", async () => {
    const itemId = randomUUID();
    world.pluggyHasItem(credentials, itemId, itemAnswer("UPDATED"));

    const answers = await Promise.all([add(world.ana, itemId), add(world.ana, itemId)]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 201]);
    expect(await world.count("pluggy_items")).toBe(1);
  });

  test("C49 without the permission an add is 403 before anything else", async () => {
    const { cookie } = world.carla;
    for (const body of [{ item_id: randomUUID() }, { item_id: "abc" }]) {
      const answer = await jsonOf(await callApi("POST", "/pluggy-connection/items", { cookie, body }));
      expect(answer).toMatchObject({ status: 403, body: { name: "forbidden" } });
    }
    expect(await world.connectionRow(world.carla)).toBeUndefined();
    expect(pluggyFakeRequests()).toEqual([]);
    expect(await world.count("pluggy_items")).toBe(0);
  });

  test("C129 an accepted add leaves the reason of the connection until a save", async () => {
    await world.updateConnection(world.ana, "attention_reason", "secret_expired");

    await world.addBank(world.ana, credentials);
    expect((await connectionOf(world.ana)).body).toMatchObject({ attention_reason: "secret_expired" });
    expect(await world.count("pluggy_items")).toBe(1);

    expect((await save(world.ana, credentials)).status).toBe(200);
    expect((await connectionOf(world.ana)).body.attention_reason).toBeNull();
  });

  test("C130 failing_since keeps its first day and ends with the failure", async () => {
    const { itemId, id } = await world.addBank(world.ana, credentials, { item: itemAnswer("UPDATING") });
    for (const [answer, keepsTheDay] of [
      [itemAnswer("UPDATING"), true],
      [itemAnswer("UPDATED"), false],
      [NEEDS_PERSON, false],
    ] as const) {
      await world.client.query("UPDATE pluggy_items SET failing_since = $1::date - 3", [today()]);
      const firstDay = await failingDay(id);
      expect(firstDay).not.toBeNull();
      world.pluggyHasItem(credentials, itemId, answer);

      expect((await add(world.ana, itemId)).status).toBe(200);
      expect(await failingDay(id)).toBe(keepsTheDay ? firstDay : null);
    }
  });
});

describe("credentials and banks together", () => {
  test("C2 a pasted secret loses the space and the line break around it", async () => {
    const pasted = newCredentials();
    world.pluggyAccepts(pasted);
    const itemId = randomUUID();
    world.pluggyHasItem(pasted, itemId, itemAnswer("UPDATED"));

    expect((await save(world.ana, { ...pasted, clientSecret: ` ${pasted.clientSecret}\n` })).status).toBe(200);
    expect((await add(world.ana, itemId)).status).toBe(201);

    const sent = pluggyFakeRequests().filter(({ path }) => path === "/auth");
    expect(sent.map(({ body }) => (JSON.parse(body ?? "") as { clientSecret: string }).clientSecret)).toEqual([
      pasted.clientSecret,
      pasted.clientSecret,
    ]);
  });
});

describe("one place writes a bank", () => {
  type Source = { file: string; text: string };
  const WRITES = [/INSERT INTO pluggy_items\b/, /SET[^;]*?\bpluggy_item_id = [^;]*?WHERE/, /\bremoved_at = NULL/];
  const CONSTS = join("api", "v1", "pluggyConnection", "consts.ts");

  const sources = (): Source[] =>
    readdirSync(join(API_ROOT, "app"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => ({ file: relative(join(API_ROOT, "app"), path), text: readFileSync(path, "utf8") }))
      .filter(({ file }) => !file.startsWith("tests") && !file.startsWith(join("infra", "migrations")));

  const topLevelOf = (text: string) => text.split(/^(?=(?:export )?(?:const|(?:async )?function|class|type|import) )/m);

  const expectOneWriter = (files: Source[]) => {
    const statements = topLevelOf(files.find(({ file }) => file === CONSTS)?.text ?? "")
      .filter((declaration) => WRITES.some((write) => write.test(declaration)))
      .map((declaration) => /const (\w+)/.exec(declaration)?.[1] ?? "");
    expect(statements.length).toBeGreaterThan(0);
    const writers = files
      .filter(({ file }) => file !== CONSTS)
      .flatMap(({ text }) => topLevelOf(text))
      .filter((declaration) => !declaration.startsWith("import "))
      .filter(
        (declaration) =>
          statements.some((name) => new RegExp(`\\b${name}\\b`).test(declaration)) ||
          WRITES.some((write) => write.test(declaration)),
      );
    expect(writers).toHaveLength(1);
    for (const name of statements) {
      expect(writers[0]).toContain(name);
    }
  };

  test("C50 one function writes a bank that is added, added again, replaced or restored", () => {
    expectOneWriter(sources());

    for (const text of [
      "const other = async (client) => await client.query(UPDATE_BANK_STATEMENT, []);",
      "const other = async (client) => await client.query(`INSERT INTO pluggy_items (id) VALUES ($1)`, []);",
    ]) {
      expect(() => expectOneWriter([...sources(), { file: "api/v1/other.ts", text }])).toThrow();
    }
  });
});

const storedAccounts = async (id: string) =>
  (await world.client.query("SELECT kind, number FROM pluggy_item_accounts WHERE item_id = $1", [id])).rows;

const bankRow = async (id: string) =>
  (await world.client.query("SELECT * FROM pluggy_items WHERE id = $1", [id])).rows[0];

describe("DELETE /api/v1/pluggy-connection/items/:id", () => {
  test("C91 removing a bank keeps its row and its accounts", async () => {
    const accounts = () => [newAccount("CHECKING_ACCOUNT")];
    const healthy = await world.addBank(world.ana, credentials, { accounts: accounts() });
    const needy = await world.addBank(world.ana, credentials, { accounts: accounts() });
    world.pluggyHasItem(credentials, needy.itemId, NEEDS_PERSON);
    expect((await add(world.ana, needy.itemId)).status).toBe(200);
    await world.setPermissions(world.carla, BOTH_PERMISSIONS);
    const hers = await world.addBank(world.carla, await world.connect(world.carla), { accounts: accounts() });
    await world.setPermissions(world.carla, ["create:session:own"]);

    for (const [person, id] of [
      [world.ana, healthy.id],
      [world.ana, needy.id],
      [world.carla, hers.id],
    ] as const) {
      const before = { row: await bankRow(id), accounts: await storedAccounts(id) };
      expect(before.accounts).toHaveLength(1);

      const response = await remove(person, id);

      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expect(await bankRow(id)).toEqual({
        ...before.row,
        removed_at: expect.any(Date),
        updated_at: expect.any(Date),
      });
      expect(await storedAccounts(id)).toEqual(before.accounts);
      const items = (await connectionOf(person)).body.items as { id: string }[];
      expect(items.map((bank) => bank.id)).not.toContain(id);
    }
  });

  test("C92 removing twice keeps the first date", async () => {
    const { id } = await world.addBank(world.ana, credentials);
    expect((await remove(world.ana, id)).status).toBe(204);
    const { removed_at } = await bankRow(id);

    expect((await remove(world.ana, id)).status).toBe(204);

    expect(removed_at).not.toBeNull();
    expect((await bankRow(id)).removed_at).toEqual(removed_at);
  });

  test("C93 another person's bank is a 404 like one that does not exist", async () => {
    const { id } = await world.addBank(world.ana, credentials);
    await world.connect(world.bob);

    const answers = [];
    for (const wrong of [id, randomUUID(), "abc"]) {
      answers.push(await jsonOf(await remove(world.bob, wrong)));
    }

    expect(answers[0]).toMatchObject({ status: 404, body: { name: "not_found_error" } });
    expect(answers).toEqual([answers[0], answers[0], answers[0]]);
    expect((await bankRow(id)).removed_at).toBeNull();
  });
});

describe("DELETE /api/v1/pluggy-connection", () => {
  test("C94 disconnecting erases the credentials and keeps the banks", async () => {
    await world.addBank(world.ana, credentials);
    await world.addBank(world.ana, credentials, { item: NEEDS_PERSON });
    await world.updateConnection(world.ana, "attention_reason", "secret_expired");
    await world.updateConnection(world.ana, "failing_since", "2026-01-02");
    const before = await world.bankRows(world.ana);
    const { items } = (await connectionOf(world.ana)).body;

    expect((await disconnect(world.ana)).status).toBe(204);

    expect(await world.connectionRow(world.ana)).toMatchObject({
      client_id: null,
      client_secret: null,
      secret_saved_at: null,
      attention_reason: null,
      failing_since: null,
    });
    expect(await world.bankRows(world.ana)).toEqual(before);
    expect(items).toHaveLength(2);
    expect((await connectionOf(world.ana)).body).toEqual({ client_id: null, attention_reason: null, items });
  });

  test("C95 disconnecting is always a 204", async () => {
    for (const person of [world.bob, world.ana, world.ana, world.carla]) {
      expect((await disconnect(person)).status).toBe(204);
    }
  });

  test("C96 connecting again finds the same banks", async () => {
    const added = [await world.addBank(world.ana, credentials), await world.addBank(world.ana, credentials)];
    expect((await disconnect(world.ana)).status).toBe(204);

    expect((await save(world.ana, credentials)).status).toBe(200);

    const { status, body } = await connectionOf(world.ana);
    expect(status).toBe(200);
    expect((body.items as { id: string }[]).map(({ id }) => id)).toEqual(added.map(({ id }) => id));
  });
});
