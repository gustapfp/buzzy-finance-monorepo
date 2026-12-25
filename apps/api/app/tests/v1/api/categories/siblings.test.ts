import { Client } from "pg";
import { createClient, DB_POOL } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import categoryModel from "api/v1/categories/model";
import type { TagResponseBody } from "api/v1/categories/types";
import classificationRuleModel from "api/v1/classification-rules/model";
import {
  applyMigrations,
  categoryNamed,
  cleanDatabase,
  createdRecord,
  listCategories,
  requestV1,
  signInNewPerson,
  TestPerson,
} from "../utils";

let client: Client;
let alice: TestPerson;
let bob: TestPerson;

const rowsOf = async (person: TestPerson) => ({
  categories: (await client.query("SELECT * FROM categories WHERE user_id = $1 ORDER BY id", [person.id])).rows,
  tags: (
    await client.query(
      "SELECT tags.* FROM tags JOIN categories ON categories.id = category_id WHERE user_id = $1 ORDER BY tags.id",
      [person.id],
    )
  ).rows,
  rules: (await client.query("SELECT * FROM classification_rules WHERE user_id = $1 ORDER BY id", [person.id])).rows,
});

const patchCategory = async (person: TestPerson, id: string, body: unknown) => {
  const response = await requestV1("PATCH", `/categories/${id}`, { cookie: person.cookie, body });
  expect(response.status).toBe(200);
};

const archiveCategory = async (person: TestPerson, id: string) => {
  expect((await requestV1("DELETE", `/categories/${id}`, { cookie: person.cookie })).status).toBe(204);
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
  bob = await signInNewPerson(client, "bob");
});

describe("the functions siblings call", () => {
  test("deleteAllOfUser removes one person's rows inside the caller's transaction and nobody else's", async () => {
    for (const person of [alice, bob]) {
      const food = await categoryNamed(person, "Alimentação");
      const delivery = await createdRecord<TagResponseBody>(person, `/categories/${food.id}/tags`, {
        name: "Delivery",
      });
      const rules = "/classification-rules";
      await createdRecord(person, rules, { text: "ifood", category_id: food.id, tag_id: delivery.id });
      await createdRecord(person, rules, { text: "padaria", category_id: food.id });
      await archiveCategory(person, (await categoryNamed(person, "Lazer")).id);
    }
    const aliceBefore = await rowsOf(alice);
    const bobBefore = await rowsOf(bob);
    expect([aliceBefore.categories.length, aliceBefore.tags.length, aliceBefore.rules.length]).toEqual([23, 1, 2]);

    await client.query("BEGIN");
    await categoryModel.deleteAllOfUser(alice.id, client);
    expect(await rowsOf(alice)).toEqual({ categories: [], tags: [], rules: [] });
    await client.query("ROLLBACK");
    expect(await rowsOf(alice)).toEqual(aliceBefore);

    await client.query("BEGIN");
    await categoryModel.deleteAllOfUser(alice.id, client);
    await client.query("COMMIT");
    expect(await rowsOf(alice)).toEqual({ categories: [], tags: [], rules: [] });
    expect((await client.query("SELECT 1 FROM tags")).rows).toHaveLength(1);
    expect(await rowsOf(bob)).toEqual(bobBefore);

    const oldIds = aliceBefore.categories.map((category) => category.id);
    const fresh = await listCategories(alice);
    expect(fresh).toHaveLength(23);
    expect(fresh.filter((category) => oldIds.includes(category.id))).toEqual([]);
  });

  test("the functions siblings call copy the set first and answer only the person's active category", async () => {
    const between = await categoryModel.findActiveByOriginKey(alice.id, "entre-minhas-contas");
    expect(between).toEqual({ category_id: expect.any(String) });
    const aliceCategories = await listCategories(alice);
    expect(aliceCategories).toHaveLength(23);
    expect(aliceCategories.map((category) => category.id)).toContain(between?.category_id);

    expect(await classificationRuleModel.matchRule(bob.id, "UBER")).toBeNull();
    expect((await rowsOf(bob)).categories).toHaveLength(23);

    const food = await categoryNamed(alice, "Alimentação");
    const lookup = () => categoryModel.findActiveByOriginKey(alice.id, "alimentacao");
    expect(await lookup()).toEqual({ category_id: food.id });
    await patchCategory(alice, food.id, { name: "Comida" });
    expect(await lookup()).toEqual({ category_id: food.id });
    await archiveCategory(alice, food.id);
    expect(await lookup()).toBeNull();
    await patchCategory(alice, food.id, { archived: false });
    expect(await lookup()).toEqual({ category_id: food.id });
    expect(await categoryModel.findActiveByOriginKey(alice.id, "zzz")).toBeNull();

    const bobFood = await categoryNamed(bob, "Alimentação");
    await patchCategory(bob, bobFood.id, { name: "Comida" });
    await createdRecord(bob, "/categories", { name: "Alimentação", kind: "expense" });
    expect(await categoryModel.findActiveByOriginKey(bob.id, "alimentacao")).toEqual({ category_id: bobFood.id });
    expect(await lookup()).toEqual({ category_id: food.id });
  });
});
