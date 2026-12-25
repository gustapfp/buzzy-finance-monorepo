import { randomUUID } from "node:crypto";
import notificationModel from "api/v1/notifications/model";
import type { NotificationKind } from "api/v1/notifications/types";
import { accountsPage, newAccount } from "../pluggy/probeClient";
import { DOWN, SECRET_EXPIRED, SECRET_REFUSED, World, add, itemAnswer, jsonOf } from "../pluggyConnection/support";
import { ISO_TIMESTAMP, callApi } from "../utils";
import type { SignedInPerson } from "../utils";

const FIELDS = ["created_at", "data", "id", "kind", "read_at", "subject"];
const NEEDS_PERSON = itemAnswer("WAITING_USER_INPUT");
const AUTHORIZATION_EXPIRED = itemAnswer("LOGIN_ERROR", { executionStatus: "USER_AUTHORIZATION_EXPIRED" });

const world = new World();

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(() => world.reset());

type Listed = { id: string; kind: string; subject: string; data: unknown; read_at: string | null; created_at: string };

const listOf = async ({ cookie }: SignedInPerson) => {
  const response = await callApi("GET", "/notifications", { cookie });
  expect(response.status).toBe(200);
  return (await response.json()) as Listed[];
};

const insert = async ({ id }: SignedInPerson, createdAt = "2026-01-02T03:04:05Z"): Promise<string> => {
  const { rows } = await world.client.query(
    "INSERT INTO notifications (user_id, kind, subject, created_at) VALUES ($1, 'bank_repeated', $2, $3) RETURNING id",
    [id, randomUUID(), createdAt],
  );
  return rows[0].id;
};

const mark = async ({ cookie }: SignedInPerson, id: string, body?: unknown) =>
  await jsonOf(await callApi("PATCH", `/notifications/${id}`, { cookie, body }));

const readAtOf = async (id: string) =>
  (await world.client.query("SELECT read_at FROM notifications WHERE id = $1", [id])).rows[0].read_at;

const written = async () =>
  (await world.client.query("SELECT user_id, kind, subject, data FROM notifications ORDER BY created_at")).rows;

describe("GET /api/v1/notifications", () => {
  test("C97 notifications are one's own, newest first, with six fields", async () => {
    expect(await listOf(world.ana)).toEqual([]);
    const middle = await insert(world.ana, "2026-02-01T12:00:00Z");
    const oldest = await insert(world.ana, "2026-01-01T12:00:00Z");
    const newest = await insert(world.ana, "2026-03-01T12:00:00Z");
    const his = await insert(world.bob);

    const hers = await listOf(world.ana);

    expect(hers.map(({ id }) => id)).toEqual([newest, middle, oldest]);
    for (const notification of hers) {
      expect(Object.keys(notification).sort()).toEqual(FIELDS);
    }
    expect((await listOf(world.bob)).map(({ id }) => id)).toEqual([his]);
  });

  test("C98 notifications stop at the 100 newest", async () => {
    await world.client.query(
      `INSERT INTO notifications (user_id, kind, subject, created_at)
      SELECT $1, 'bank_repeated', n::text, '2026-01-01T00:00:00Z'::timestamptz + n * interval '1 minute'
      FROM generate_series(1, 101) AS n`,
      [world.ana.id],
    );

    const subjects = (await listOf(world.ana)).map(({ subject }) => subject);

    expect(subjects).toEqual(Array.from({ length: 100 }, (_, index) => String(101 - index)));
  });
});

describe("PATCH /api/v1/notifications/:id", () => {
  test("C99 marking read twice keeps the first date", async () => {
    const id = await insert(world.ana);

    const first = await mark(world.ana, id, { read: true });
    const second = await mark(world.ana, id, { read: true });

    expect(first.status).toBe(200);
    expect(Object.keys(first.body).sort()).toEqual(FIELDS);
    expect(first.body.id).toBe(id);
    expect(first.body.read_at).toMatch(ISO_TIMESTAMP);
    expect(second).toEqual(first);
  });

  test("C100 another person's notification is a 404", async () => {
    const his = await insert(world.bob);

    for (const id of [his, randomUUID(), "abc"]) {
      expect(await mark(world.ana, id, { read: true })).toMatchObject({
        status: 404,
        body: { name: "not_found_error", status_code: 404 },
      });
    }
    expect(await readAtOf(his)).toBeNull();
  });

  test("C101 anything but read true is a 422", async () => {
    const id = await insert(world.ana);

    for (const body of [{ read: false }, {}, undefined]) {
      const answer = await mark(world.ana, id, body);
      expect(answer).toMatchObject({ status: 422, body: { name: "validation_error" } });
      expect(answer.body.message).toMatch(/\bread\b/);
    }
    expect(await readAtOf(id)).toBeNull();
  });
});

describe("what adding a bank writes", () => {
  const attention = (bankId: string, reason: string) => ({
    user_id: world.ana.id,
    kind: "bank_attention",
    subject: `${bankId}:${reason}`,
    data: { reason },
  });

  test("C102 a bank that enters needs attention writes one notification", async () => {
    const credentials = await world.connect(world.ana);

    const added = await world.addBank(world.ana, credentials, { item: NEEDS_PERSON });
    expect(await written()).toEqual([attention(added.id, "bank_needs_person")]);

    for (const before of ["attention_reason = NULL", "removed_at = now()"]) {
      await world.reset();
      const again = await world.connect(world.ana);
      const { itemId, id } = await world.addBank(world.ana, again);
      await world.client.query(`UPDATE pluggy_items SET ${before} WHERE id = $1`, [id]);
      expect(await written()).toEqual([]);
      world.pluggyHasItem(again, itemId, NEEDS_PERSON);

      expect((await add(world.ana, itemId)).ok).toBe(true);
      expect(await written()).toEqual([attention(id, "bank_needs_person")]);
    }
  });

  test("C103 an expired secret writes one notification", async () => {
    const credentials = await world.connect(world.ana);
    world.pluggyAnswersAuth(credentials, SECRET_EXPIRED);

    expect((await add(world.ana, randomUUID())).status).toBe(422);

    const { id } = await world.connectionRow(world.ana);
    expect(await written()).toEqual([
      {
        user_id: world.ana.id,
        kind: "connection_attention",
        subject: `${id}:secret_expired`,
        data: { reason: "secret_expired" },
      },
    ]);
  });

  test("C104 nothing to do writes no notification", async () => {
    const credentials = await world.connect(world.ana);
    const account = newAccount("CHECKING_ACCOUNT");
    await world.addBank(world.ana, credentials, { accounts: [account] });
    await world.addBank(world.ana, credentials, { item: itemAnswer("UPDATING") });

    const itemId = randomUUID();
    world.pluggyHasItem(credentials, itemId, itemAnswer("UPDATED"), accountsPage([account]));
    expect((await add(world.ana, itemId)).status).toBe(409);
    world.pluggyHasItem(credentials, itemId, DOWN);
    expect((await add(world.ana, itemId)).status).toBe(503);
    world.pluggyAnswersAuth(credentials, SECRET_REFUSED);
    expect((await add(world.ana, itemId)).status).toBe(422);

    expect(await written()).toEqual([]);
  });

  test("C106 the same notice is written once a month and another reason is another notice", async () => {
    const credentials = await world.connect(world.ana);
    world.pluggyAnswersAuth(credentials, SECRET_EXPIRED);
    const failedAdd = async () => expect((await add(world.ana, randomUUID())).status).toBe(422);

    await failedAdd();
    await failedAdd();
    expect(await world.count("notifications")).toBe(1);

    await world.client.query("UPDATE notifications SET created_at = created_at - interval '1 month'");
    await failedAdd();
    expect(await world.count("notifications")).toBe(2);

    await world.client.query("DELETE FROM notifications");
    world.pluggyAccepts(credentials);
    const { itemId, id } = await world.addBank(world.ana, credentials, { item: NEEDS_PERSON });
    world.pluggyHasItem(credentials, itemId, AUTHORIZATION_EXPIRED);
    expect((await add(world.ana, itemId)).status).toBe(200);
    expect(await written()).toEqual([attention(id, "bank_needs_person"), attention(id, "authorization_expired")]);
  });
});

describe("the notifications table", () => {
  test("C107 the month of a notification is São Paulo's", async () => {
    for (const [createdAt, month] of [
      ["2027-02-01T02:30:00Z", "2027-01-01"],
      ["2027-02-01T03:00:00Z", "2027-02-01"],
    ] as const) {
      const id = await insert(world.ana, createdAt);
      const { rows } = await world.client.query("SELECT month::text FROM notifications WHERE id = $1", [id]);
      expect(rows).toEqual([{ month }]);
    }
  });

  test("C108 notify writes once, inside the transaction it is given", async () => {
    const kinds: NotificationKind[] = [
      "connection_attention",
      "bank_attention",
      "bank_repeated",
      "secret_expiring",
      "authorization_expiring",
    ];
    const subject = randomUUID();
    const notifyAll = async () => {
      for (const kind of kinds) {
        await notificationModel.notify({ userId: world.ana.id, kind, subject, data: { kind } }, world.client);
      }
    };

    await world.client.query("BEGIN");
    await notifyAll();
    await world.client.query("ROLLBACK");
    expect(await written()).toEqual([]);

    await notifyAll();
    await notifyAll();
    const rows = await written();
    expect(rows).toHaveLength(kinds.length);
    for (const kind of kinds) {
      expect(rows).toContainEqual({ user_id: world.ana.id, kind, subject, data: { kind } });
    }
  });

  test("C109 the tables refuse the duplicates the plan names", async () => {
    const itemId = randomUUID();
    const connect = async ({ id }: SignedInPerson): Promise<string> =>
      (await world.client.query("INSERT INTO pluggy_connections (user_id) VALUES ($1) RETURNING id", [id])).rows[0].id;
    const addItem = async (connectionId: string) =>
      await world.client.query("INSERT INTO pluggy_items (connection_id, pluggy_item_id) VALUES ($1, $2)", [
        connectionId,
        itemId,
      ]);
    const write = async () =>
      await world.client.query("INSERT INTO notifications (user_id, kind, subject) VALUES ($1, 'bank_repeated', 'x')", [
        world.ana.id,
      ]);
    const [hers, his] = [await connect(world.ana), await connect(world.bob)];
    await addItem(hers);
    await addItem(his);
    await write();

    for (const again of [() => connect(world.ana), () => addItem(hers), write]) {
      await expect(again()).rejects.toMatchObject({ code: "23505" });
    }
  });
});
