import type { CategoryResponseBody } from "api/v1/categories/types";
import { ERASED_TABLES, KEPT_TABLES, PERSONAL_DATA_ERASERS } from "api/v1/data/consts";
import { createClient } from "infra/database/database";
import { newAccount } from "../pluggy/probeClient";
import { World, connectionOf, deleteMyData, itemAnswer, remove, save } from "../pluggyConnection/support";
import { callApi, createdRecord, listCategories, requestV1, untilWaitingForALock } from "../utils";
import type { TestPerson } from "../utils";

const NOTHING = { client_id: null, attention_reason: null, items: [] };
const SEVEN_TABLES = [
  "pluggy_connections",
  "pluggy_items",
  "pluggy_item_accounts",
  "notifications",
  "categories",
  "tags",
  "classification_rules",
];

const world = new World();

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(() => world.reset());

const notificationsOf = async ({ cookie }: TestPerson) =>
  (await (await callApi("GET", "/notifications", { cookie })).json()) as { id: string }[];

const pets = { name: "Pets", kind: "expense" };

// A connection, a bank with an account, a notification about a second bank, and a category of the person's own with an
// etiqueta and a rule, beside the 23 it starts with.
const fill = async (person: TestPerson) => {
  const credentials = await world.connect(person);
  const bank = await world.addBank(person, credentials, { accounts: [newAccount("CHECKING_ACCOUNT")] });
  await world.addBank(person, credentials, { item: itemAnswer("WAITING_USER_INPUT") });
  expect(await notificationsOf(person)).toHaveLength(1);
  const category = await createdRecord<CategoryResponseBody>(person, "/categories", pets);
  const tag = await createdRecord(person, `/categories/${category.id}/tags`, { name: "Vet" });
  await createdRecord(person, "/classification-rules", { text: "petz", category_id: category.id, tag_id: tag.id });
  return { credentials, bank };
};

const rowsOf = async ({ id }: TestPerson) => {
  const select = async (sql: string) => (await world.client.query(sql, [id])).rows;
  return {
    connections: await select("SELECT * FROM pluggy_connections WHERE user_id = $1"),
    banks: await select(
      `SELECT * FROM pluggy_items
      WHERE connection_id IN (SELECT id FROM pluggy_connections WHERE user_id = $1) ORDER BY id`,
    ),
    accounts: await select(
      `SELECT pluggy_item_accounts.* FROM pluggy_item_accounts
      JOIN pluggy_items ON pluggy_items.id = item_id
      JOIN pluggy_connections ON pluggy_connections.id = connection_id
      WHERE user_id = $1 ORDER BY item_id, kind, number`,
    ),
    notifications: await select("SELECT * FROM notifications WHERE user_id = $1 ORDER BY id"),
    categories: await select("SELECT * FROM categories WHERE user_id = $1 ORDER BY id"),
    tags: await select(
      "SELECT tags.* FROM tags JOIN categories ON categories.id = category_id WHERE user_id = $1 ORDER BY tags.id",
    ),
    rules: await select("SELECT * FROM classification_rules WHERE user_id = $1 ORDER BY id"),
  };
};

describe("DELETE /api/v1/data", () => {
  test("C110 delete my data leaves nothing to read", async () => {
    await fill(world.ana);

    const response = await deleteMyData(world.ana);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(await connectionOf(world.ana)).toEqual({ status: 200, body: NOTHING });
    expect(await notificationsOf(world.ana)).toEqual([]);
  });

  test("C111 delete my data is a 204 with nothing to delete", async () => {
    for (const person of [world.ana, world.carla]) {
      expect((await deleteMyData(person)).status).toBe(204);
    }
  });

  test("C112 delete my data keeps the account and its session", async () => {
    const { credentials } = await fill(world.ana);
    const { cookie, id } = world.ana;
    const accountRows = async () => ({
      users: (await world.client.query("SELECT * FROM users WHERE id = $1", [id])).rows,
      session: (await world.client.query("SELECT * FROM session WHERE user_id = $1 ORDER BY id", [id])).rows,
      account: (await world.client.query("SELECT * FROM account WHERE user_id = $1 ORDER BY id", [id])).rows,
    });
    const userOf = async () => {
      const response = await callApi("GET", "/user", { cookie });
      return { status: response.status, body: (await response.json()) as { permission: string[] } };
    };
    const [before, user] = [await accountRows(), await userOf()];
    expect([before.users, before.session, before.account].map(({ length }) => length > 0)).toEqual([true, true, true]);

    expect((await deleteMyData(world.ana)).status).toBe(204);

    // Every request with a session renews it, this one too: only these two columns may move, and only forward.
    const rows = await accountRows();
    const renewed = before.session.map((session, index) => {
      const { expires_at, updated_at } = rows.session[index] ?? {};
      expect(expires_at.getTime()).toBeGreaterThanOrEqual(session.expires_at.getTime());
      expect(updated_at.getTime()).toBeGreaterThanOrEqual(session.updated_at.getTime());
      return { ...session, expires_at, updated_at };
    });
    expect(rows).toEqual({ ...before, session: renewed });
    const after = await userOf();
    expect(after.status).toBe(200);
    expect(after.body.permission).toEqual(user.body.permission);
    expect((await save(world.ana, credentials)).status).toBe(200);
  });

  test("C113 removed banks and read notifications go too", async () => {
    const { bank } = await fill(world.ana);
    expect((await remove(world.ana, bank.id)).status).toBe(204);
    const [notification] = await notificationsOf(world.ana);
    const { cookie } = world.ana;
    const read = await callApi("PATCH", `/notifications/${notification?.id}`, { cookie, body: { read: true } });
    expect(read.status).toBe(200);
    const { connections, banks, accounts, notifications } = await rowsOf(world.ana);
    expect([connections, banks, accounts, notifications].map(({ length }) => length)).toEqual([1, 2, 1, 1]);
    const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);

    expect((await deleteMyData(world.ana)).status).toBe(204);

    for (const [table, column, hers] of [
      ["pluggy_connections", "id", ids(connections)],
      ["pluggy_connections", "user_id", [world.ana.id]],
      ["pluggy_items", "id", ids(banks)],
      ["pluggy_item_accounts", "item_id", ids(banks)],
      ["notifications", "id", ids(notifications)],
      ["notifications", "user_id", [world.ana.id]],
    ] as const) {
      const { rows } = await world.client.query(`SELECT * FROM ${table} WHERE ${column} = ANY($1::uuid[])`, [hers]);
      expect({ table, column, rows }).toEqual({ table, column, rows: [] });
    }
  });

  test("C114 delete my data touches nobody else", async () => {
    await fill(world.ana);
    await fill(world.bob);
    const before = await rowsOf(world.bob);
    expect(Object.values(before).map(({ length }) => length)).toEqual([1, 2, 1, 1, 24, 1, 1]);

    expect((await deleteMyData(world.ana)).status).toBe(204);

    expect(await rowsOf(world.bob)).toEqual(before);
  });

  test("C118 delete my data is all or nothing", async () => {
    await fill(world.ana);
    const before = await rowsOf(world.ana);
    await world.client.query(
      "CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused'; END $$",
    );
    try {
      for (const table of ["notifications", "categories"]) {
        await world.client.query(
          `CREATE TRIGGER refuse_delete BEFORE DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION refuse_delete()`,
        );
        expect((await deleteMyData(world.ana)).status).toBe(503);
        expect(await rowsOf(world.ana)).toEqual(before);
        await world.client.query(`DROP TRIGGER refuse_delete ON ${table}`);
      }
    } finally {
      await world.client.query("DROP FUNCTION refuse_delete CASCADE");
    }
  });

  test("C143 categories, etiquetas and rules go, and the next read gives the 23 starting ones again", async () => {
    await fill(world.ana);
    const { categories, tags, rules } = await rowsOf(world.ana);
    expect([categories, tags, rules].map(({ length }) => length)).toEqual([24, 1, 1]);

    expect((await deleteMyData(world.ana)).status).toBe(204);

    const left = await rowsOf(world.ana);
    expect([left.categories, left.tags, left.rules]).toEqual([[], [], []]);
    expect(await world.count("tags")).toBe(0);
    const fresh = await listCategories(world.ana, "?archived=include");
    expect(fresh).toHaveLength(23);
    expect(fresh.map(({ name }) => name)).not.toContain(pets.name);
    expect(fresh.filter(({ id }) => categories.some((old) => old.id === id))).toEqual([]);
  });

  // Holds `table` until both requests wait: `first` for the table, then `second` for the lock `first` has taken.
  const bothAtOnce = async (table: string, first: () => Promise<Response>, second: () => Promise<Response>) => {
    const blocker = createClient();
    await blocker.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query(`LOCK TABLE ${table} IN SHARE MODE`);
      const firstAnswer = first();
      await untilWaitingForALock(world.client, "relation");
      const secondAnswer = second();
      await untilWaitingForALock(world.client, "advisory");
      await blocker.query("COMMIT");
      return [(await firstAnswer).status, (await secondAnswer).status];
    } finally {
      await blocker.end();
    }
  };

  const createPets = () => requestV1("POST", "/categories", { cookie: world.ana.cookie, body: pets });

  test("C144 a category created while the data is erased comes with a fresh 23", async () => {
    const old = await listCategories(world.ana);

    expect(await bothAtOnce("classification_rules", () => deleteMyData(world.ana), createPets)).toEqual([204, 201]);

    const categories = await listCategories(world.ana);
    expect(categories).toHaveLength(24);
    expect(categories.map(({ name }) => name)).toContain(pets.name);
    expect(categories.filter(({ id }) => old.some((before) => before.id === id))).toEqual([]);
  });

  test("C145 data erased while a category is created takes that category too", async () => {
    await listCategories(world.ana);

    expect(await bothAtOnce("categories", createPets, () => deleteMyData(world.ana))).toEqual([201, 204]);

    expect((await rowsOf(world.ana)).categories).toEqual([]);
    expect(await listCategories(world.ana)).toHaveLength(23);
  });

  test("C146 data erased while a rule is created or edited waits for that write and takes the rule too", async () => {
    const [category] = await listCategories(world.ana);
    const erase = () => deleteMyData(world.ana);

    const create = () =>
      requestV1("POST", "/classification-rules", {
        cookie: world.ana.cookie,
        body: { text: "petz", category_id: category?.id },
      });
    expect(await bothAtOnce("classification_rules", create, erase)).toEqual([201, 204]);
    expect((await rowsOf(world.ana)).rules).toEqual([]);

    const [fresh] = await listCategories(world.ana);
    const rule = await createdRecord(world.ana, "/classification-rules", { text: "petz", category_id: fresh?.id });
    const edit = () =>
      requestV1("PATCH", `/classification-rules/${rule.id}`, { cookie: world.ana.cookie, body: { text: "cobasi" } });
    expect(await bothAtOnce("classification_rules", edit, erase)).toEqual([200, 204]);
    expect((await rowsOf(world.ana)).rules).toEqual([]);
  });
});

type ForeignKey = { child: string; parent: string; cascades: boolean };

// What breaks the rule of the plan's door 7, for a list of erasers given by the tables each one empties.
const brokenRules = async (erasers: string[][]): Promise<string[]> => {
  const withUserId: { table_name: string }[] = (
    await world.client.query(
      "SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'user_id'",
    )
  ).rows;
  const foreignKeys: ForeignKey[] = (
    await world.client.query(
      `SELECT child.relname AS child, parent.relname AS parent, confdeltype = 'c' AS cascades
      FROM pg_constraint
      JOIN pg_class AS child ON child.oid = conrelid
      JOIN pg_class AS parent ON parent.oid = confrelid
      WHERE contype = 'f'`,
    )
  ).rows;

  const listed = [...KEPT_TABLES, ...erasers.flat()];
  const unlisted = withUserId.map(({ table_name }) => table_name).filter((table) => !listed.includes(table));

  // The first eraser that deletes rows of each table, by itself or through a cascade.
  const firstEraser = new Map<string, number>();
  const reach = (table: string, eraser: number) => {
    if ((firstEraser.get(table) ?? Infinity) <= eraser) {
      return;
    }
    firstEraser.set(table, eraser);
    foreignKeys
      .filter(({ parent, cascades }) => parent === table && cascades)
      .forEach(({ child }) => reach(child, eraser));
  };
  erasers.forEach((tables, eraser) => tables.forEach((table) => reach(table, eraser)));

  const blocked = foreignKeys.filter(({ child, parent, cascades }) => {
    const deletedBy = firstEraser.get(parent);
    const emptiedBy = erasers.findIndex((tables) => tables.includes(child));
    return deletedBy !== undefined && !cascades && (emptiedBy === -1 || emptiedBy >= deletedBy);
  });
  return [...unlisted, ...blocked.map(({ child, parent }) => `${child} -> ${parent}`)];
};

describe("every table of a person", () => {
  const today = PERSONAL_DATA_ERASERS.map(({ tables }) => tables);

  const onASchemaWith = async (ddl: string, check: () => Promise<void>) => {
    await world.client.query("BEGIN");
    try {
      await world.client.query(ddl);
      await check();
    } finally {
      await world.client.query("ROLLBACK");
    }
  };

  test("C115 every table of a person is erased or kept on purpose", async () => {
    expect(await brokenRules(today)).toEqual([]);
    expect(ERASED_TABLES).toEqual(today.flat());
    expect(ERASED_TABLES).toEqual(expect.arrayContaining(SEVEN_TABLES));
  });

  test("C116 a new table with user_id on no list breaks the rule", async () => {
    await onASchemaWith("CREATE TABLE left_out (user_id uuid)", async () => {
      expect(await brokenRules(today)).toEqual(["left_out"]);
    });
  });

  test("C117 a foreign key without cascade breaks the rule unless an earlier eraser empties it", async () => {
    const direct = "CREATE TABLE leaf (item_id uuid REFERENCES pluggy_items (id))";
    const below = `
      CREATE TABLE branch (id uuid PRIMARY KEY, item_id uuid REFERENCES pluggy_items (id) ON DELETE CASCADE);
      CREATE TABLE leaf (branch_id uuid REFERENCES branch (id));
    `;
    for (const [ddl, broken] of [
      [direct, "leaf -> pluggy_items"],
      [below, "leaf -> branch"],
    ] as const) {
      await onASchemaWith(ddl, async () => {
        expect(await brokenRules(today)).toEqual([broken]);
        expect(await brokenRules([["leaf"], ...today])).toEqual([]);
        expect(await brokenRules([...today, ["leaf"]])).toEqual([broken]);
      });
    }
  });
});
