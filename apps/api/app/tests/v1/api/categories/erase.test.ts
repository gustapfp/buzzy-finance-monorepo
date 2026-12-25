import { Client } from "pg";
import { createClient, DB_POOL } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import categoryModel from "api/v1/categories/model";
import type { CategoryResponseBody } from "api/v1/categories/types";
import {
  applyMigrations,
  categoryNamed,
  cleanDatabase,
  createdRecord,
  listCategories,
  requestDuringTransaction,
  requestV1,
  signInNewPerson,
  TestPerson,
  untilWaitingForALock,
} from "../utils";

let client: Client;
let alice: TestPerson;

const eraseAlice = (eraser: Client) => categoryModel.deleteAllOfUser(alice.id, eraser);

const post = (path: string, body: unknown) => requestV1("POST", path, { cookie: alice.cookie, body });

const createPets = () => post("/categories", { name: "Pets", kind: "expense" });

const countRows = async (table: string) => (await client.query(`SELECT 1 FROM ${table}`)).rows.length;

const expectAFreshSet = async (oldCategories: CategoryResponseBody[], others: string[] = []) => {
  const oldIds = oldCategories.map((category) => category.id);
  const categories = await listCategories(alice, "?archived=include");
  expect(categories).toHaveLength(23 + others.length);
  expect(categories.filter((category) => oldIds.includes(category.id))).toEqual([]);
  expect(categories.map((category) => category.name)).toEqual(expect.arrayContaining(others));
  const between = await categoryNamed(alice, "Entre minhas contas");
  expect(await categoryModel.findActiveByOriginKey(alice.id, "entre-minhas-contas")).toEqual({
    category_id: between.id,
  });
};

beforeAll(async () => {
  await waitForServices();
  client = createClient();
  await client.connect();
});

afterAll(async () => {
  await client.end();
  await DB_POOL.end();
});

beforeEach(async () => {
  await cleanDatabase(client);
  await applyMigrations();
  alice = await signInNewPerson(client, "alice");
});

describe("an erase at the same moment as another call", () => {
  test("a category created during an erase ends with the fresh 23 and itself", async () => {
    const old = await listCategories(alice);

    const response = await requestDuringTransaction(client, eraseAlice, createPets);

    expect(response.status).toBe(201);
    await expectAFreshSet(old, ["Pets"]);
  });

  test("an erase during the creation of a category erases that category too", async () => {
    const old = await listCategories(alice);
    const blocker = createClient();
    const eraser = createClient();
    await blocker.connect();
    await eraser.connect();
    try {
      // Lets the creation read and take its own lock, and stops it at its INSERT.
      await blocker.query("BEGIN");
      await blocker.query("LOCK TABLE categories IN SHARE MODE");
      const creation = createPets();
      await untilWaitingForALock(client, "relation");

      await eraser.query("BEGIN");
      const erase = eraseAlice(eraser);
      await untilWaitingForALock(client, "advisory");
      await blocker.query("COMMIT");

      expect((await creation).status).toBe(201);
      await erase;
      await eraser.query("COMMIT");
    } finally {
      await blocker.end();
      await eraser.end();
    }

    expect(await countRows("categories")).toBe(0);
    await expectAFreshSet(old);
  });

  test("an etiqueta or a rule created during an erase is refused with a 4xx and leaves nothing", async () => {
    const old = await listCategories(alice);
    const food = await categoryNamed(alice, "Alimentação");

    const tag = await requestDuringTransaction(client, eraseAlice, () =>
      post(`/categories/${food.id}/tags`, { name: "Delivery" }),
    );
    expect(tag.status).toBe(404);
    expect(await tag.json()).toMatchObject({ name: "not_found_error" });
    expect([await countRows("categories"), await countRows("tags")]).toEqual([0, 0]);
    await expectAFreshSet(old);

    const newFood = await categoryNamed(alice, "Alimentação");
    const rule = await requestDuringTransaction(client, eraseAlice, () =>
      post("/classification-rules", { text: "ifood", category_id: newFood.id }),
    );
    expect(rule.status).toBe(422);
    expect(await rule.json()).toMatchObject({
      name: "validation_error",
      message: expect.stringContaining("category_id"),
    });
    expect([await countRows("categories"), await countRows("classification_rules")]).toEqual([0, 0]);
    await expectAFreshSet(old);
  });

  test("a first lookup waits for an erase and copies all 23, a list of a person with categories does not wait", async () => {
    const lookup = await requestDuringTransaction(client, eraseAlice, () =>
      categoryModel.findActiveByOriginKey(alice.id, "entre-minhas-contas"),
    );
    expect(lookup).toEqual({ category_id: expect.any(String) });
    expect(await countRows("categories")).toBe(23);

    await createdRecord(alice, "/categories", { name: "Pets", kind: "expense" });
    await client.query("BEGIN");
    try {
      await eraseAlice(client);
      expect(await listCategories(alice)).toHaveLength(24);
    } finally {
      await client.query("ROLLBACK");
    }
  });
});
