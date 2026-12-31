import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import type { CategoryResponseBody, TagResponseBody } from "api/v1/categories/types";
import {
  applyMigrations,
  categoryNamed,
  cleanDatabase,
  listCategories,
  requestDuringInsert,
  requestV1,
  signInNewPerson,
  TestPerson,
} from "../utils";

let client: Client;
let alice: TestPerson;
let food: CategoryResponseBody;
let leisure: CategoryResponseBody;

const create = (categoryId: string, body: unknown) =>
  requestV1("POST", `/categories/${categoryId}/tags`, { cookie: alice.cookie, body });

const patch = (id: string, body: unknown) => requestV1("PATCH", `/tags/${id}`, { cookie: alice.cookie, body });

const archive = (id: string) => requestV1("DELETE", `/tags/${id}`, { cookie: alice.cookie });

const bodyOf = async (response: Response) => (await response.json()) as TagResponseBody;

const createdTag = async (categoryId: string, name: string): Promise<TagResponseBody> => {
  const response = await create(categoryId, { name });
  expect(response.status).toBe(201);
  return await bodyOf(response);
};

const storedTag = async (id: string) => (await client.query("SELECT * FROM tags WHERE id = $1", [id])).rows[0];

const countTags = async () => (await client.query("SELECT 1 FROM tags")).rows.length;

const listedTags = async (categoryId: string, query = "") =>
  (await listCategories(alice, query)).find((category) => category.id === categoryId)?.tags.map((tag) => tag.name);

const expectRefusal = async (response: Response, status: number, name: string, field = "") => {
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status,
    body: { name, message: expect.stringContaining(field) },
  });
};

const heldTag = (name: string, nameKey: string) => ({
  statement: "INSERT INTO tags (category_id, name, name_key) VALUES ($1, $2, $3)",
  values: [food.id, name, nameKey],
});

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

describe("POST /api/v1/categories/:id/tags", () => {
  test("an etiqueta is created with 201 and listed inside its category", async () => {
    const response = await create(food.id, { name: "Delivery" });
    const tag = await bodyOf(response);

    expect(response.status).toBe(201);
    expect(tag).toMatchObject({ category_id: food.id, name: "Delivery", archived_at: null });
    for (const category of await listCategories(alice)) {
      expect(category.tags).toEqual(category.id === food.id ? [tag] : []);
    }
  });

  test("the etiquetas of a category list by name ignoring case and accents", async () => {
    const home = await categoryNamed(alice, "Moradia");
    await createdTag(home.id, "Aluguel");
    await createdTag(home.id, "Água");

    expect(await listedTags(home.id)).toEqual(["Água", "Aluguel"]);
  });

  test("an etiqueta name holds 1 to 40 characters and an invalid one answers 422 naming name", async () => {
    for (const name of ["", "  ", undefined, "a".repeat(41)]) {
      await expectRefusal(await create(food.id, { name }), 422, "validation_error", "name");
    }
    expect(await countTags()).toBe(0);

    const tag = await createdTag(food.id, "a".repeat(40));
    for (const name of ["", "  ", "b".repeat(41)]) {
      await expectRefusal(await patch(tag.id, { name }), 422, "validation_error", "name");
    }
    expect((await storedTag(tag.id)).name).toBe("a".repeat(40));

    const renamed = await patch(tag.id, { name: ` ${"b".repeat(40)} ` });
    expect(renamed.status).toBe(200);
    expect((await bodyOf(renamed)).name).toBe("b".repeat(40));
  });
});

describe("an etiqueta name in use", () => {
  test("an etiqueta name in use in its category answers 409 by the state of the other one", async () => {
    const delivery = await createdTag(food.id, "Delivery");
    const market = await createdTag(food.id, "Mercado");

    await expectRefusal(await create(food.id, { name: "delivery" }), 409, "conflict_error");
    await expectRefusal(await patch(market.id, { name: "DELIVERY" }), 409, "conflict_error");
    expect((await storedTag(market.id)).name).toBe("Mercado");

    expect((await archive(delivery.id)).status).toBe(204);
    await expectRefusal(await create(food.id, { name: "delivery" }), 409, "archived_name_conflict");
    await expectRefusal(await patch(market.id, { name: "DELIVERY" }), 409, "archived_name_conflict");
    expect((await storedTag(market.id)).name).toBe("Mercado");
    expect(await countTags()).toBe(2);

    await createdTag(leisure.id, "Delivery");
  });

  test("an etiqueta name taken between the check and the write answers 409, never a 5xx", async () => {
    for (let index = 1; index <= 10; index += 1) {
      const responses = await Promise.all([
        create(food.id, { name: `Pão ${index}` }),
        create(food.id, { name: `PAO ${index}` }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      const loser = responses.find((response) => response.status === 409) as Response;
      await expectRefusal(loser, 409, "conflict_error");
      expect(await countTags()).toBe(index);
    }

    const created = await requestDuringInsert(client, heldTag("Feira", "feira"), () =>
      create(food.id, { name: "feira" }),
    );
    await expectRefusal(created, 409, "conflict_error");

    const market = await createdTag(food.id, "Mercado");
    const renamed = await requestDuringInsert(client, heldTag("Padaria", "padaria"), () =>
      patch(market.id, { name: "padaria" }),
    );
    await expectRefusal(renamed, 409, "conflict_error");
    expect((await storedTag(market.id)).name).toBe("Mercado");
  });
});

describe("PATCH /api/v1/tags/:id", () => {
  test("an etiqueta is renamed with 200 in the same category", async () => {
    const delivery = await createdTag(food.id, "Delivery");

    const response = await patch(delivery.id, { name: "Entrega" });

    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toMatchObject({ id: delivery.id, category_id: food.id, name: "Entrega" });
    expect(await listedTags(food.id)).toEqual(["Entrega"]);
  });

  test("an archived etiqueta is restored with 200 and archived true answers 422", async () => {
    const delivery = await createdTag(food.id, "Delivery");
    await archive(delivery.id);
    expect(await listedTags(food.id)).toEqual([]);

    const restored = await patch(delivery.id, { archived: false });
    expect(restored.status).toBe(200);
    expect(await bodyOf(restored)).toMatchObject({ id: delivery.id, archived_at: null });
    expect(await listedTags(food.id)).toEqual(["Delivery"]);

    await expectRefusal(await patch(delivery.id, { archived: true }), 422, "validation_error", "archived");
    expect((await storedTag(delivery.id)).archived_at).toBeNull();
  });

  test("an etiqueta never moves to another category", async () => {
    const delivery = await createdTag(food.id, "Delivery");

    for (const body of [{ category_id: leisure.id }, { name: "X", category_id: leisure.id }]) {
      await expectRefusal(await patch(delivery.id, body), 409, "conflict_error");
      expect(await storedTag(delivery.id)).toMatchObject({ name: "Delivery", category_id: food.id });
    }

    const accepted = await patch(delivery.id, { name: "X", category_id: food.id });
    expect(accepted.status).toBe(200);
    expect(await bodyOf(accepted)).toMatchObject({ name: "X", category_id: food.id });
  });
});

describe("archiving", () => {
  test("an archived etiqueta leaves its category's tags and stays under archived=include", async () => {
    const delivery = await createdTag(food.id, "Delivery");

    expect((await archive(delivery.id)).status).toBe(204);

    const stored = await storedTag(delivery.id);
    expect(stored.archived_at).toBeInstanceOf(Date);
    expect(await listedTags(food.id)).toEqual([]);
    expect((await categoryNamed(alice, "Alimentação")).tags).toMatchObject([
      { id: delivery.id, archived_at: stored.archived_at.toISOString() },
    ]);

    expect((await archive(delivery.id)).status).toBe(204);
    expect((await storedTag(delivery.id)).archived_at).toEqual(stored.archived_at);
  });

  test("a category keeps its etiquetas through archive and restore and takes no new one while archived", async () => {
    await createdTag(food.id, "Delivery");
    const fair = await createdTag(food.id, "Feira");
    await archive(fair.id);
    const path = `/categories/${food.id}`;
    expect((await requestV1("DELETE", path, { cookie: alice.cookie })).status).toBe(204);

    expect(await listedTags(food.id, "?archived=include")).toEqual(["Delivery", "Feira"]);
    await expectRefusal(await create(food.id, { name: "Padaria" }), 409, "conflict_error");
    expect(await countTags()).toBe(2);

    const restored = await requestV1("PATCH", path, { cookie: alice.cookie, body: { archived: false } });
    expect(restored.status).toBe(200);
    expect(((await restored.json()) as CategoryResponseBody).tags.map((tag) => tag.name)).toEqual(["Delivery"]);
    expect(await listedTags(food.id)).toEqual(["Delivery"]);
    expect((await storedTag(fair.id)).archived_at).toBeInstanceOf(Date);
  });

  test("an etiqueta inside an archived category is renamed, archived and restored", async () => {
    const delivery = await createdTag(food.id, "Delivery");
    await requestV1("DELETE", `/categories/${food.id}`, { cookie: alice.cookie });

    const renamed = await patch(delivery.id, { name: "Entrega" });
    expect(renamed.status).toBe(200);
    expect((await bodyOf(renamed)).name).toBe("Entrega");

    expect((await archive(delivery.id)).status).toBe(204);
    expect((await storedTag(delivery.id)).archived_at).toBeInstanceOf(Date);

    const restored = await patch(delivery.id, { archived: false });
    expect(restored.status).toBe(200);
    expect((await bodyOf(restored)).archived_at).toBeNull();

    const category = await categoryNamed(alice, "Alimentação");
    expect(category.archived_at).not.toBeNull();
    expect(category.tags).toMatchObject([{ name: "Entrega", archived_at: null }]);
  });
});
