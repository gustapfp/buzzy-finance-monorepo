import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import { randomUUID } from "node:crypto";
import {
  applyMigrations,
  cleanDatabase,
  ISO_TIMESTAMP,
  listCategories,
  requestV1,
  signInNewPerson,
  TestPerson,
} from "../utils";

let client: Client;
let alice: TestPerson;

const storedCategories = async (person: TestPerson) =>
  (await client.query("SELECT * FROM categories WHERE user_id = $1", [person.id])).rows;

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
});

describe("Buzzy's starting set", () => {
  test("the first list answers 200 with 23 categories, 15 expense, 5 income and 3 transfer", async () => {
    const categories = await listCategories(alice);

    expect(categories).toHaveLength(23);
    const ofKind = (kind: string) => categories.filter((category) => category.kind === kind);
    expect(ofKind("expense")).toHaveLength(15);
    expect(ofKind("income")).toHaveLength(5);
    expect(ofKind("transfer")).toHaveLength(3);
    for (const category of categories) {
      expect(category).toMatchObject({
        tags: [],
        archived_at: null,
        created_at: expect.stringMatching(ISO_TIMESTAMP),
        updated_at: expect.stringMatching(ISO_TIMESTAMP),
      });
    }
  });

  test("the 23 copied rows hold the kind, name and key of the starting set", async () => {
    const expected = [
      ["expense", "Alimentação", "alimentacao"],
      ["expense", "Moradia", "moradia"],
      ["expense", "Transporte", "transporte"],
      ["expense", "Saúde", "saude"],
      ["expense", "Educação", "educacao"],
      ["expense", "Lazer", "lazer"],
      ["expense", "Assinaturas", "assinaturas"],
      ["expense", "Compras", "compras"],
      ["expense", "Viagem", "viagem"],
      ["expense", "Seguros", "seguros"],
      ["expense", "Impostos", "impostos"],
      ["expense", "Tarifas e juros", "tarifas-e-juros"],
      ["expense", "Empréstimos e financiamentos", "emprestimos-e-financiamentos"],
      ["expense", "Doações", "doacoes"],
      ["expense", "Outros", "outros"],
      ["income", "Salário", "salario"],
      ["income", "Aposentadoria e benefícios", "aposentadoria-e-beneficios"],
      ["income", "Renda extra", "renda-extra"],
      ["income", "Rendimentos", "rendimentos"],
      ["income", "Outras receitas", "outras-receitas"],
      ["transfer", "Entre minhas contas", "entre-minhas-contas"],
      ["transfer", "Pagamento de fatura", "pagamento-de-fatura"],
      ["transfer", "Investimentos", "investimentos"],
    ];

    await listCategories(alice);

    const copied = (await storedCategories(alice)).map((row) => [row.kind, row.name, row.origin_key]);
    expect(copied).toHaveLength(23);
    for (const triple of expected) {
      expect(copied).toContainEqual(triple);
    }
  });

  test("a new person has no rule and gets 200 with an empty list", async () => {
    const response = await requestV1("GET", "/classification-rules", { cookie: alice.cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  test("the starting set lists by kind and then by name ignoring case and accents", async () => {
    const categories = await listCategories(alice);

    expect(categories.map((category) => `${category.kind}: ${category.name}`)).toEqual([
      "expense: Alimentação",
      "expense: Assinaturas",
      "expense: Compras",
      "expense: Doações",
      "expense: Educação",
      "expense: Empréstimos e financiamentos",
      "expense: Impostos",
      "expense: Lazer",
      "expense: Moradia",
      "expense: Outros",
      "expense: Saúde",
      "expense: Seguros",
      "expense: Tarifas e juros",
      "expense: Transporte",
      "expense: Viagem",
      "income: Aposentadoria e benefícios",
      "income: Outras receitas",
      "income: Renda extra",
      "income: Rendimentos",
      "income: Salário",
      "transfer: Entre minhas contas",
      "transfer: Investimentos",
      "transfer: Pagamento de fatura",
    ]);
  });

  test("the second list answers the same 23 ids", async () => {
    const first = await listCategories(alice);
    const second = await listCategories(alice);

    expect(second).toHaveLength(23);
    expect(second.map((category) => category.id)).toEqual(first.map((category) => category.id));
  });

  test("first requests sent at once all answer 200 and leave 23 categories", async () => {
    for (let index = 0; index < 10; index += 1) {
      const person = await signInNewPerson(client, `person${index}`);

      const responses = await Promise.all(
        ["/categories", "/classification-rules"]
          .flatMap((path) => [path, path, path])
          .map(async (path) => ({ path, response: await requestV1("GET", path, { cookie: person.cookie }) })),
      );

      for (const { path, response } of responses) {
        expect({ index, path, status: response.status }).toEqual({ index, path, status: 200 });
        expect(await response.json()).toHaveLength(path === "/categories" ? 23 : 0);
      }
      expect(await storedCategories(person)).toHaveLength(23);
    }
  });

  test("a copy that fails halfway leaves nothing and the next request copies all 23", async () => {
    await client.query(`
      CREATE FUNCTION refuse_investimentos() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.origin_key = 'investimentos' THEN
          RAISE EXCEPTION 'the copy fails here';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER refuse_investimentos BEFORE INSERT ON categories
      FOR EACH ROW EXECUTE FUNCTION refuse_investimentos();
    `);

    const failed = await requestV1("GET", "/categories", { cookie: alice.cookie });

    expect(failed.status).toBeGreaterThanOrEqual(500);
    expect(await storedCategories(alice)).toHaveLength(0);

    await client.query("DROP TRIGGER refuse_investimentos ON categories");

    expect(await listCategories(alice)).toHaveLength(23);
  });

  test("água created by hand lists before Alimentação", async () => {
    const created = await requestV1("POST", "/categories", {
      cookie: alice.cookie,
      body: { name: "água", kind: "expense" },
    });
    expect(created.status).toBe(201);

    const names = (await listCategories(alice)).map((category) => category.name);
    expect(names.slice(0, 2)).toEqual(["água", "Alimentação"]);
  });

  test("a first call that creates a category finds the set already copied", async () => {
    const created = await requestV1("POST", "/categories", {
      cookie: alice.cookie,
      body: { name: "Pets", kind: "expense" },
    });
    expect(created.status).toBe(201);
    expect(await listCategories(alice)).toHaveLength(24);

    const bob = await signInNewPerson(client, "bob");
    const refused = await requestV1("POST", "/categories", {
      cookie: bob.cookie,
      body: { name: "Lazer", kind: "expense" },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ name: "conflict_error" });
    expect(await listCategories(bob)).toHaveLength(23);
  });

  test("a first call that ends in 404 leaves the 23 categories copied", async () => {
    const response = await requestV1("PATCH", `/categories/${randomUUID()}`, {
      cookie: alice.cookie,
      body: { name: "X" },
    });

    expect(response.status).toBe(404);
    expect(await storedCategories(alice)).toHaveLength(23);
  });

  test("a person whose categories are archived does not get the set again", async () => {
    const archivable = (await listCategories(alice)).filter((category) => category.kind !== "transfer");
    expect(archivable).toHaveLength(20);
    for (const category of archivable) {
      const response = await requestV1("DELETE", `/categories/${category.id}`, { cookie: alice.cookie });
      expect(response.status).toBe(204);
    }

    expect((await listCategories(alice)).map((category) => category.kind)).toEqual([
      "transfer",
      "transfer",
      "transfer",
    ]);
    expect(await storedCategories(alice)).toHaveLength(23);

    await client.query("UPDATE categories SET archived_at = COALESCE(archived_at, now()) WHERE user_id = $1", [
      alice.id,
    ]);

    expect(await listCategories(alice)).toEqual([]);
    expect(await storedCategories(alice)).toHaveLength(23);
  });
});
