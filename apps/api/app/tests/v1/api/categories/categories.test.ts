import { Client } from "pg";
import { createClient, DB_POOL } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import categoryModel from "api/v1/categories/model";
import type { CategoryResponseBody } from "api/v1/categories/types";
import {
  applyMigrations,
  categoryNamed,
  cleanDatabase,
  ISO_TIMESTAMP,
  listCategories,
  requestDuringInsert,
  requestV1,
  signInNewPerson,
  TestPerson,
} from "../utils";

let client: Client;
let alice: TestPerson;

const create = (body: unknown, person = alice) => requestV1("POST", "/categories", { cookie: person.cookie, body });

const patch = (id: string, body: unknown) => requestV1("PATCH", `/categories/${id}`, { cookie: alice.cookie, body });

const archive = (id: string) => requestV1("DELETE", `/categories/${id}`, { cookie: alice.cookie });

const bodyOf = async (response: Response) => (await response.json()) as CategoryResponseBody;

const createdId = async (body: unknown, person = alice): Promise<string> => {
  const response = await create(body, person);
  expect(response.status).toBe(201);
  return (await bodyOf(response)).id;
};

const storedCategory = async (id: string) =>
  (await client.query("SELECT * FROM categories WHERE id = $1", [id])).rows[0];

const countCategories = async () => (await client.query("SELECT 1 FROM categories")).rows.length;

const expectRefusal = async (response: Response, status: number, name: string, field = "") => {
  expect({ status: response.status, body: await response.json() }).toMatchObject({
    status,
    body: { name, message: expect.stringContaining(field) },
  });
};

const heldCategory = (name: string, nameKey: string, archivedAt: Date | null = null) => ({
  statement: "INSERT INTO categories (user_id, name, name_key, kind, archived_at) VALUES ($1, $2, $3, 'expense', $4)",
  values: [alice.id, name, nameKey, archivedAt],
});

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

describe("POST /api/v1/categories", () => {
  test("a category of each of the 3 kinds is created with 201 and listed", async () => {
    for (const kind of ["expense", "income", "transfer"]) {
      const response = await create({ name: `Novo ${kind}`, kind });
      const body = await bodyOf(response);

      expect(response.status).toBe(201);
      expect(body).toMatchObject({ name: `Novo ${kind}`, kind, tags: [], archived_at: null });
      expect((await listCategories(alice)).filter((category) => category.id === body.id)).toEqual([body]);
    }
  });

  test("a category name holds 1 to 40 characters after trimming and an invalid one answers 422 naming name", async () => {
    await listCategories(alice);
    for (const name of ["", "  ", undefined, 7, "a".repeat(41)]) {
      await expectRefusal(await create({ name, kind: "expense" }), 422, "validation_error", "name");
    }
    expect(await countCategories()).toBe(23);

    expect(await createdId({ name: "ã".repeat(40), kind: "expense" })).toBeDefined();
    const padded = await create({ name: `     ${"b".repeat(40)}     `, kind: "expense" });
    expect(padded.status).toBe(201);
    expect((await bodyOf(padded)).name).toBe("b".repeat(40));

    const pets = await create({ name: "  Pets   da casa ", kind: "expense" });
    const petsBody = await bodyOf(pets);
    expect(pets.status).toBe(201);
    expect(petsBody.name).toBe("Pets da casa");
    expect((await storedCategory(petsBody.id)).name).toBe("Pets da casa");
  });

  test("a category name typed with separate accents counts and is stored composed", async () => {
    const typed = "ã".repeat(40).normalize("NFD");
    expect(typed).toHaveLength(80);

    const response = await create({ name: typed, kind: "expense" });
    const body = await bodyOf(response);

    expect(response.status).toBe(201);
    expect(body.name).toBe("ã".repeat(40).normalize("NFC"));
    expect((await storedCategory(body.id)).name).toBe(body.name);
    await expectRefusal(await create({ name: `${typed}a`, kind: "expense" }), 422, "validation_error", "name");
  });

  test("a missing or unknown kind answers 422 naming kind and saves nothing", async () => {
    await listCategories(alice);
    for (const kind of [undefined, "saving", "Expense", null]) {
      await expectRefusal(await create({ name: "Pets", kind }), 422, "validation_error", "kind");
    }

    const withoutBody = await create(undefined);
    expect(withoutBody.status).toBe(422);
    const { message } = (await withoutBody.json()) as { message: string };
    expect(message).toContain("name");
    expect(message).toContain("kind");
    expect(await countCategories()).toBe(23);
  });
});

describe("a name in use", () => {
  test("a name in use by an active category answers 409 conflict_error on create and on rename", async () => {
    const leisure = await categoryNamed(alice, "Lazer");

    for (const body of [
      { name: "alimentacao", kind: "expense" },
      { name: "alimentacao", kind: "income" },
      { name: "TARIFAS  E  JUROS", kind: "expense" },
    ]) {
      await expectRefusal(await create(body), 409, "conflict_error");
    }
    await expectRefusal(await patch(leisure.id, { name: "alimentacao" }), 409, "conflict_error");

    expect(await countCategories()).toBe(23);
    expect((await storedCategory(leisure.id)).name).toBe("Lazer");
  });

  test("a name in use by an archived category answers 409 archived_name_conflict and restoring it is the way back", async () => {
    const leisure = await categoryNamed(alice, "Lazer");
    const shopping = await categoryNamed(alice, "Compras");
    expect((await archive(leisure.id)).status).toBe(204);

    await expectRefusal(await create({ name: "lazer", kind: "expense" }), 409, "archived_name_conflict");
    await expectRefusal(await patch(shopping.id, { name: "Lazer" }), 409, "archived_name_conflict");
    expect(await countCategories()).toBe(23);
    expect((await storedCategory(shopping.id)).name).toBe("Compras");

    const restored = await patch(leisure.id, { archived: false });
    expect(restored.status).toBe(200);
    expect((await bodyOf(restored)).id).toBe(leisure.id);
    expect(await categoryModel.findActiveByOriginKey(alice.id, "lazer")).toEqual({ category_id: leisure.id });
  });

  test("another person's names never collide and a category can change the case of its own name", async () => {
    const bob = await signInNewPerson(client, "bob");
    await createdId({ name: "Pets", kind: "expense" });
    await createdId({ name: "Pets", kind: "expense" }, bob);

    const food = await categoryNamed(alice, "Alimentação");
    const response = await patch(food.id, { name: "alimentação" });

    expect(response.status).toBe(200);
    expect((await bodyOf(response)).name).toBe("alimentação");
  });

  test("two creations of one category name at once give one 201 and one 409", async () => {
    await listCategories(alice);
    for (let index = 1; index <= 10; index += 1) {
      const responses = await Promise.all([
        create({ name: `Pão ${index}`, kind: "expense" }),
        create({ name: `PAO ${index}`, kind: "expense" }),
      ]);

      expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      const loser = responses.find((response) => response.status === 409) as Response;
      await expectRefusal(loser, 409, "conflict_error");
      expect(await countCategories()).toBe(23 + index);
    }
  });

  test("a category name taken between the check and the write answers 409, never a 5xx", async () => {
    const leisure = await categoryNamed(alice, "Lazer");

    const created = await requestDuringInsert(client, heldCategory("Pets", "pets"), () =>
      create({ name: "pets", kind: "expense" }),
    );
    await expectRefusal(created, 409, "conflict_error");

    const renamed = await requestDuringInsert(client, heldCategory("Pets 2", "pets 2"), () =>
      patch(leisure.id, { name: "pets 2" }),
    );
    await expectRefusal(renamed, 409, "conflict_error");
    expect((await storedCategory(leisure.id)).name).toBe("Lazer");

    const archived = await requestDuringInsert(client, heldCategory("Pets 3", "pets 3", new Date()), () =>
      create({ name: "pets 3", kind: "expense" }),
    );
    await expectRefusal(archived, 409, "archived_name_conflict");
    expect(await countCategories()).toBe(26);
  });

  test("renames to one name at once give one 200 and one 409, and restores at once both answer 200", async () => {
    const leisure = await categoryNamed(alice, "Lazer");
    const shopping = await categoryNamed(alice, "Compras");

    const renames = await Promise.all(
      [leisure, shopping].map(async (category) => ({
        category,
        response: await patch(category.id, { name: "Diversos" }),
      })),
    );

    expect(renames.map(({ response }) => response.status).sort()).toEqual([200, 409]);
    for (const { category, response } of renames) {
      const stored = await storedCategory(category.id);
      if (response.status === 409) {
        await expectRefusal(response, 409, "conflict_error");
        expect(stored.name).toBe(category.name);
      } else {
        expect(stored.name).toBe("Diversos");
      }
    }

    const travel = await categoryNamed(alice, "Viagem");
    await archive(travel.id);
    const restores = await Promise.all([patch(travel.id, { archived: false }), patch(travel.id, { archived: false })]);
    expect(restores.map((response) => response.status)).toEqual([200, 200]);
    expect((await storedCategory(travel.id)).archived_at).toBeNull();
  });
});

describe("PATCH /api/v1/categories/:id", () => {
  test("a rename to an invalid name answers 422 and keeps the stored name", async () => {
    const leisure = await categoryNamed(alice, "Lazer");
    for (const name of ["  ", "a".repeat(41)]) {
      await expectRefusal(await patch(leisure.id, { name }), 422, "validation_error", "name");
    }
    expect((await storedCategory(leisure.id)).name).toBe("Lazer");
  });

  test("a renamed category keeps its origin", async () => {
    const food = await categoryNamed(alice, "Alimentação");

    const response = await patch(food.id, { name: "Comida" });

    expect(response.status).toBe(200);
    expect(await bodyOf(response)).toMatchObject({ id: food.id, name: "Comida" });
    expect(await categoryModel.findActiveByOriginKey(alice.id, "alimentacao")).toEqual({ category_id: food.id });
    expect((await listCategories(alice)).find((category) => category.id === food.id)?.name).toBe("Comida");
  });

  test("another kind answers 409 and changes nothing, the same kind is accepted", async () => {
    const leisure = await categoryNamed(alice, "Lazer");

    for (const body of [{ kind: "income" }, { name: "X", kind: "income" }]) {
      await expectRefusal(await patch(leisure.id, body), 409, "conflict_error");
      expect(await storedCategory(leisure.id)).toMatchObject({ name: "Lazer", kind: "expense" });
    }

    const accepted = await patch(leisure.id, { name: "X", kind: "expense" });
    expect(accepted.status).toBe(200);
    expect(await bodyOf(accepted)).toMatchObject({ name: "X", kind: "expense" });
  });

  test("an unknown kind in a PATCH answers 422 naming kind and changes nothing", async () => {
    const leisure = await categoryNamed(alice, "Lazer");

    for (const body of [{ kind: "saving" }, { name: "X", kind: "saving" }]) {
      await expectRefusal(await patch(leisure.id, body), 422, "validation_error", "kind");
      expect(await storedCategory(leisure.id)).toMatchObject({ name: "Lazer", kind: "expense" });
    }
  });

  test("origin_key is ignored in a body and archived true answers 422 naming archived", async () => {
    const leisure = await categoryNamed(alice, "Lazer");

    expect((await patch(leisure.id, { name: "Y", origin_key: "alimentacao" })).status).toBe(200);
    expect(await storedCategory(leisure.id)).toMatchObject({ name: "Y", origin_key: "lazer" });

    const pets = await createdId({ name: "Pets", kind: "expense", origin_key: "zzz" });
    expect((await storedCategory(pets)).origin_key).toBeNull();

    await expectRefusal(await patch(leisure.id, { name: "Z", archived: true }), 422, "validation_error", "archived");
    expect(await storedCategory(leisure.id)).toMatchObject({ name: "Y", archived_at: null });
  });

  test("an archived category answers no origin lookup and can still be renamed", async () => {
    const food = await categoryNamed(alice, "Alimentação");
    await archive(food.id);

    expect(await categoryModel.findActiveByOriginKey(alice.id, "alimentacao")).toBeNull();

    const renamed = await patch(food.id, { name: "Comida" });
    expect(renamed.status).toBe(200);
    expect(await bodyOf(renamed)).toMatchObject({
      name: "Comida",
      archived_at: expect.stringMatching(ISO_TIMESTAMP),
    });
  });

  test("a category is restored with 200 and restoring an active one changes nothing", async () => {
    const leisure = await categoryNamed(alice, "Lazer");
    await archive(leisure.id);
    expect((await listCategories(alice)).map((category) => category.id)).not.toContain(leisure.id);

    const restored = await patch(leisure.id, { archived: false });
    const restoredBody = await bodyOf(restored);
    expect(restored.status).toBe(200);
    expect(restoredBody.archived_at).toBeNull();
    expect((await listCategories(alice)).map((category) => category.id)).toContain(leisure.id);

    const again = await patch(leisure.id, { archived: false });
    expect(again.status).toBe(200);
    expect(await bodyOf(again)).toEqual(restoredBody);
  });
});

describe("DELETE /api/v1/categories/:id", () => {
  test("an archived category leaves the list, stays under archived=include and a second DELETE keeps its date", async () => {
    const leisure = await categoryNamed(alice, "Lazer");

    expect((await archive(leisure.id)).status).toBe(204);

    const stored = await storedCategory(leisure.id);
    expect(stored.archived_at).toBeInstanceOf(Date);
    expect((await listCategories(alice)).map((category) => category.id)).not.toContain(leisure.id);
    const included = await listCategories(alice, "?archived=include");
    expect(included).toHaveLength(23);
    expect(included.find((category) => category.id === leisure.id)?.archived_at).toBe(stored.archived_at.toISOString());
    expect(await listCategories(alice, "?archived=1")).toHaveLength(22);

    expect((await archive(leisure.id)).status).toBe(204);
    expect((await storedCategory(leisure.id)).archived_at).toEqual(stored.archived_at);
  });

  test("the 3 transfer categories of the set refuse to be archived, one made by hand does not", async () => {
    for (const name of ["Entre minhas contas", "Pagamento de fatura", "Investimentos"]) {
      const { id } = await categoryNamed(alice, name);
      await expectRefusal(await archive(id), 409, "conflict_error");
      expect((await storedCategory(id)).archived_at).toBeNull();
    }

    const own = await categoryNamed(alice, "Entre minhas contas");
    expect((await patch(own.id, { name: "Minhas contas" })).status).toBe(200);
    await expectRefusal(await archive(own.id), 409, "conflict_error");
    expect((await storedCategory(own.id)).archived_at).toBeNull();

    const piggyBank = await createdId({ name: "Cofrinho", kind: "transfer" });
    expect((await archive(piggyBank)).status).toBe(204);
  });
});
