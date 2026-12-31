import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import type { CategoryResponseBody, TagResponseBody } from "api/v1/categories/types";
import type { RuleResponseBody } from "api/v1/classification-rules/types";
import {
  applyMigrations,
  categoryNamed,
  cleanDatabase,
  createdRecord,
  requestDuringInsert,
  requestV1,
  signInNewPerson,
  TestPerson,
} from "../utils";

let client: Client;
let alice: TestPerson;
let food: CategoryResponseBody;
let leisure: CategoryResponseBody;

const RULES = "/classification-rules";

const create = (body: unknown, person = alice) => requestV1("POST", RULES, { cookie: person.cookie, body });

const patch = (id: string, body: unknown) => requestV1("PATCH", `${RULES}/${id}`, { cookie: alice.cookie, body });

const createdRule = (body: Record<string, unknown>) => createdRecord<RuleResponseBody>(alice, RULES, body);

const createdTag = (category: CategoryResponseBody, name: string, person = alice) =>
  createdRecord<TagResponseBody>(person, `/categories/${category.id}/tags`, { name });

const archive = async (path: string) => {
  expect((await requestV1("DELETE", path, { cookie: alice.cookie })).status).toBe(204);
};

const listRules = async (): Promise<RuleResponseBody[]> => {
  const response = await requestV1("GET", RULES, { cookie: alice.cookie });
  expect(response.status).toBe(200);
  return (await response.json()) as RuleResponseBody[];
};

const storedRules = async () => (await client.query("SELECT * FROM classification_rules ORDER BY id")).rows;

const storedRule = async (id: string) =>
  (await client.query("SELECT * FROM classification_rules WHERE id = $1", [id])).rows[0];

const expectRefusal = async (response: Response, status: number, name: string, field = "") => {
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status,
    body: { name, message: expect.stringContaining(field) },
  });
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
  alice = await signInNewPerson(client, "alice");
  food = await categoryNamed(alice, "Alimentação");
  leisure = await categoryNamed(alice, "Lazer");
});

describe("classification rules", () => {
  test("a rule is created with 201, its text trimmed, with or without an etiqueta", async () => {
    const bread = await create({ text: "  Pão   de  Açúcar ", category_id: food.id });
    expect(bread.status).toBe(201);
    expect(await bread.json()).toMatchObject({ text: "Pão de Açúcar", category_id: food.id, tag_id: null });

    const delivery = await createdTag(food, "Delivery");
    const ifood = await create({ text: "ifood", category_id: food.id, tag_id: delivery.id });
    expect(ifood.status).toBe(201);
    expect(await ifood.json()).toMatchObject({ text: "ifood", category_id: food.id, tag_id: delivery.id });
  });

  test("rules list newest first", async () => {
    const uber = await createdRule({ text: "uber", category_id: leisure.id });
    await createdRule({ text: "ifood", category_id: food.id });
    await createdRule({ text: "netflix", category_id: leisure.id });
    expect((await listRules()).map((rule) => rule.text)).toEqual(["netflix", "ifood", "uber"]);

    expect((await patch(uber.id, { category_id: food.id })).status).toBe(200);
    expect((await listRules()).map((rule) => rule.text)).toEqual(["netflix", "ifood", "uber"]);
  });

  test("a rule text holds 3 to 100 characters and an invalid one answers 422 naming text", async () => {
    const invalid = ["ub", "  ub  ", undefined, "a".repeat(101)];
    for (const text of invalid) {
      await expectRefusal(await create({ text, category_id: food.id }), 422, "validation_error", "text");
    }
    await expectRefusal(await create(undefined), 422, "validation_error", "text");
    // Three combining accents and no letter: compared as empty, such a text would match every description.
    await expectRefusal(await create({ text: "\u0301\u0301\u0301", category_id: food.id }), 422, "validation_error");
    expect(await storedRules()).toEqual([]);

    for (const text of ["abc", "uber", "b".repeat(100)]) {
      await createdRule({ text, category_id: food.id });
    }

    const [newest] = await listRules();
    for (const text of ["ub", "  ub  ", "a".repeat(101)]) {
      await expectRefusal(await patch(newest?.id ?? "", { text }), 422, "validation_error", "text");
    }
    expect((await storedRule(newest?.id ?? "")).text).toBe("b".repeat(100));
  });

  test("a rule text typed with separate accents counts and is stored composed", async () => {
    const response = await create({ text: "ã".repeat(100).normalize("NFD"), category_id: food.id });

    expect(response.status).toBe(201);
    const body = (await response.json()) as RuleResponseBody;
    expect(body.text).toBe("ã".repeat(100).normalize("NFC"));
    expect((await storedRule(body.id)).text).toBe(body.text);
  });

  test("a rule text already in use answers 409 conflict_error on create and on edit", async () => {
    const ifood = await createdRule({ text: "ifood", category_id: food.id });
    await createdRule({ text: "Pão de açúcar", category_id: food.id });
    const uber = await createdRule({ text: "uber", category_id: leisure.id });

    await expectRefusal(await create({ text: "IFOOD", category_id: leisure.id }), 409, "conflict_error");
    await expectRefusal(await create({ text: "pao de acucar", category_id: food.id }), 409, "conflict_error");
    await expectRefusal(await patch(uber.id, { text: "IFOOD" }), 409, "conflict_error");
    expect((await storedRule(uber.id)).text).toBe("uber");

    await archive(`/categories/${food.id}`);
    await expectRefusal(await create({ text: "ifood", category_id: leisure.id }), 409, "conflict_error");
    expect(await storedRules()).toHaveLength(3);

    const bob = await signInNewPerson(client, "bob");
    const bobFood = await categoryNamed(bob, "Alimentação");
    expect((await create({ text: "ifood", category_id: bobFood.id }, bob)).status).toBe(201);

    const sameRule = await patch(ifood.id, { text: "iFood" });
    expect(sameRule.status).toBe(200);
    expect(await sameRule.json()).toMatchObject({ id: ifood.id, text: "iFood" });
  });

  test("a rule text taken between the check and the write answers 409, never a 5xx", async () => {
    for (let index = 1; index <= 10; index += 1) {
      const responses = await Promise.all([
        create({ text: `pão ${index}`, category_id: food.id }),
        create({ text: `PAO ${index}`, category_id: leisure.id }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      const loser = responses.find((response) => response.status === 409) as Response;
      await expectRefusal(loser, 409, "conflict_error");
      expect(await storedRules()).toHaveLength(index);
    }

    const heldRule = (text: string) => ({
      statement: "INSERT INTO classification_rules (user_id, text, text_key, category_id) VALUES ($1, $2, $3, $4)",
      values: [alice.id, text, text, food.id],
    });
    const created = await requestDuringInsert(client, heldRule("spotify"), () =>
      create({ text: "SPOTIFY", category_id: food.id }),
    );
    await expectRefusal(created, 409, "conflict_error");

    const uber = await createdRule({ text: "uber", category_id: leisure.id });
    const edited = await requestDuringInsert(client, heldRule("netflix"), () => patch(uber.id, { text: "netflix" }));
    await expectRefusal(edited, 409, "conflict_error");
    expect((await storedRule(uber.id)).text).toBe("uber");
  });

  test("a rule refuses a category that is not an active one of the person with 422 naming category_id", async () => {
    const bob = await signInNewPerson(client, "bob");
    const archived = await categoryNamed(alice, "Viagem");
    await archive(`/categories/${archived.id}`);
    const rule = await createdRule({ text: "ifood", category_id: food.id });
    const before = await storedRules();

    const refused = [(await categoryNamed(bob, "Alimentação")).id, randomUUID(), "not-a-uuid", archived.id];
    for (const category_id of [...refused, undefined]) {
      await expectRefusal(await create({ text: "uber", category_id }), 422, "validation_error", "category_id");
    }
    for (const category_id of refused) {
      await expectRefusal(await patch(rule.id, { category_id }), 422, "validation_error", "category_id");
    }
    expect(await storedRules()).toEqual(before);
  });

  test("a rule refuses an etiqueta that is not an active one of its category with 422 naming tag_id", async () => {
    const bob = await signInNewPerson(client, "bob");
    const delivery = await createdTag(food, "Delivery");
    const cinema = await createdTag(leisure, "Cinema");
    const archived = await createdTag(food, "Feira");
    await archive(`/tags/${archived.id}`);
    const bobTag = await createdTag(await categoryNamed(bob, "Alimentação"), "Delivery", bob);
    const rule = await createdRule({ text: "ifood", category_id: food.id, tag_id: delivery.id });
    const before = await storedRules();

    for (const tag_id of [cinema.id, archived.id, bobTag.id, randomUUID(), "not-a-uuid"]) {
      await expectRefusal(
        await create({ text: "uber", category_id: food.id, tag_id }),
        422,
        "validation_error",
        "tag_id",
      );
      await expectRefusal(await patch(rule.id, { tag_id }), 422, "validation_error", "tag_id");
    }
    await expectRefusal(await patch(rule.id, { category_id: leisure.id }), 422, "validation_error", "tag_id");
    expect(await storedRules()).toEqual(before);

    const withoutTag = await patch(rule.id, { category_id: leisure.id, tag_id: null });
    expect(withoutTag.status).toBe(200);
    expect(await withoutTag.json()).toMatchObject({ category_id: leisure.id, tag_id: null });

    expect((await patch(rule.id, { category_id: food.id, tag_id: delivery.id })).status).toBe(200);
    const withNewTag = await patch(rule.id, { category_id: leisure.id, tag_id: cinema.id });
    expect(withNewTag.status).toBe(200);
    expect(await withNewTag.json()).toMatchObject({ category_id: leisure.id, tag_id: cinema.id });
  });

  test("a rule is edited with 200 and deleted for good with 204", async () => {
    const delivery = await createdTag(food, "Delivery");
    const rule = await createdRule({ text: "ifood", category_id: food.id });

    const steps = [
      { change: { tag_id: delivery.id }, result: { text: "ifood", category_id: food.id, tag_id: delivery.id } },
      { change: { text: "ifood sp" }, result: { text: "ifood sp", category_id: food.id, tag_id: delivery.id } },
      { change: { tag_id: null }, result: { text: "ifood sp", category_id: food.id, tag_id: null } },
      { change: { category_id: leisure.id }, result: { text: "ifood sp", category_id: leisure.id, tag_id: null } },
    ];
    for (const { change, result } of steps) {
      const response = await patch(rule.id, change);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ id: rule.id, ...result });
      expect(await listRules()).toMatchObject([{ id: rule.id, ...result }]);
    }

    await archive(`${RULES}/${rule.id}`);
    expect(await listRules()).toEqual([]);
    expect(await storedRules()).toEqual([]);
    expect((await requestV1("DELETE", `${RULES}/${rule.id}`, { cookie: alice.cookie })).status).toBe(404);
  });

  test("archiving a category or an etiqueta keeps every rule in the list", async () => {
    const cinema = await createdTag(leisure, "Cinema");
    await createdRule({ text: "ifood", category_id: food.id });
    await createdRule({ text: "padaria", category_id: food.id });
    await createdRule({ text: "ingresso", category_id: leisure.id, tag_id: cinema.id });
    const before = await listRules();

    await archive(`/categories/${food.id}`);
    await archive(`/tags/${cinema.id}`);

    const after = await listRules();
    expect(after).toHaveLength(3);
    expect(after).toEqual(before);
    expect(after[0]?.tag_id).toBe(cinema.id);
  });

  test("the text of a rule is edited while its category or its etiqueta is archived", async () => {
    const delivery = await createdTag(food, "Delivery");
    const pair = { category_id: food.id, tag_id: delivery.id };
    const rule = await createdRule({ text: "ifood", ...pair });

    await archive(`/tags/${delivery.id}`);
    const withArchivedTag = await patch(rule.id, { text: "ifood sp" });
    expect(withArchivedTag.status).toBe(200);
    expect(await withArchivedTag.json()).toMatchObject({ text: "ifood sp", ...pair });

    await archive(`/categories/${food.id}`);
    const withArchivedCategory = await patch(rule.id, { text: "ifood rj" });
    expect(withArchivedCategory.status).toBe(200);
    expect(await withArchivedCategory.json()).toMatchObject({ text: "ifood rj", ...pair });

    const withPair = await patch(rule.id, { text: "ifood mg", category_id: food.id });
    await expectRefusal(withPair, 422, "validation_error", "category_id");
    expect((await storedRule(rule.id)).text).toBe("ifood rj");
  });
});
