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
  ISO_TIMESTAMP,
  listCategories,
  requestV1,
  signInNewPerson,
  TestPerson,
  UNAUTHORIZED_BODY,
} from "../utils";

const METHOD_NOT_ALLOWED_BODY = {
  name: "method_not_allowed",
  message: "Method not allowed.",
  action: "Please, check the docs or contact the support to use the right method.",
  status_code: 405,
};

const CATEGORY_KEYS = ["id", "name", "kind", "archived_at", "created_at", "updated_at", "tags"];
const TAG_KEYS = ["id", "category_id", "name", "archived_at", "created_at", "updated_at"];
const RULE_KEYS = ["id", "text", "category_id", "tag_id", "created_at", "updated_at"];

let client: Client;
let alice: TestPerson;
let pets: CategoryResponseBody;
let vet: TagResponseBody;
let rule: RuleResponseBody;

const storedRows = async () => ({
  categories: (await client.query("SELECT * FROM categories ORDER BY id")).rows,
  tags: (await client.query("SELECT * FROM tags ORDER BY id")).rows,
  rules: (await client.query("SELECT * FROM classification_rules ORDER BY id")).rows,
});

const routesWithAnId = (ids: { category: string; tag: string; rule: string }) => [
  { method: "PATCH", path: `/categories/${ids.category}`, body: { name: "Novo" } },
  { method: "DELETE", path: `/categories/${ids.category}` },
  { method: "POST", path: `/categories/${ids.category}/tags`, body: { name: "Novo" } },
  { method: "PATCH", path: `/tags/${ids.tag}`, body: { name: "Novo" } },
  { method: "DELETE", path: `/tags/${ids.tag}` },
  { method: "PATCH", path: `/classification-rules/${ids.rule}`, body: { text: "novo texto" } },
  { method: "DELETE", path: `/classification-rules/${ids.rule}` },
];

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
  pets = await createdRecord<CategoryResponseBody>(alice, "/categories", { name: "Pets", kind: "expense" });
  vet = await createdRecord<TagResponseBody>(alice, `/categories/${pets.id}/tags`, { name: "Veterinário" });
  rule = await createdRecord<RuleResponseBody>(alice, "/classification-rules", {
    text: "petshop",
    category_id: pets.id,
    tag_id: vet.id,
  });
});

describe("access to categories, etiquetas and rules", () => {
  test("all 11 routes answer 401 without a valid session and write nothing", async () => {
    const bob = await signInNewPerson(client, "bob");
    const before = await storedRows();
    const routes = [
      { method: "GET", path: "/categories" },
      { method: "POST", path: "/categories", body: { name: "Novo", kind: "expense" } },
      { method: "GET", path: "/classification-rules" },
      { method: "POST", path: "/classification-rules", body: { text: "novo texto", category_id: pets.id } },
      ...routesWithAnId({ category: pets.id, tag: vet.id, rule: rule.id }),
    ];
    expect(routes).toHaveLength(11);

    for (const { method, path, body } of routes) {
      for (const cookie of [undefined, "better-auth.session_token=invented.session"]) {
        const response = await requestV1(method, path, { cookie, body });
        expect({ method, path, cookie, status: response.status, body: await response.json() }).toEqual({
          method,
          path,
          cookie,
          status: 401,
          body: UNAUTHORIZED_BODY,
        });
      }
    }

    expect(await storedRows()).toEqual(before);
    expect(before.categories.filter((category) => category.user_id === bob.id)).toEqual([]);
  });

  test("all 7 routes with an id answer 404 for a malformed, an unknown and another person's id", async () => {
    const bob = await signInNewPerson(client, "bob");
    await listCategories(bob);
    const before = await storedRows();
    const unknown = randomUUID();
    const cases = [
      ...routesWithAnId({ category: "not-a-uuid", tag: "not-a-uuid", rule: "not-a-uuid" }),
      ...routesWithAnId({ category: unknown, tag: unknown, rule: unknown }),
      ...routesWithAnId({ category: pets.id, tag: vet.id, rule: rule.id }),
    ];
    expect(cases).toHaveLength(21);

    for (const { method, path, body } of [
      ...cases,
      { method: "PATCH", path: `/categories/${pets.id}`, body: { name: "" } },
    ]) {
      const response = await requestV1(method, path, { cookie: bob.cookie, body });
      expect({ method, path, status: response.status, body: await response.json() }).toMatchObject({
        method,
        path,
        status: 404,
        body: { name: "not_found_error" },
      });
    }

    expect(await storedRows()).toEqual(before);
  });

  test("a person never lists another person's categories, etiquetas or rules", async () => {
    const leisure = await categoryNamed(alice, "Lazer");
    await requestV1("DELETE", `/categories/${leisure.id}`, { cookie: alice.cookie });
    const aliceIds = (await listCategories(alice, "?archived=include")).map((category) => category.id);
    expect(aliceIds).toHaveLength(24);
    const bob = await signInNewPerson(client, "bob");

    for (const query of ["", "?archived=include"]) {
      const categories = await listCategories(bob, query);
      expect(categories).toHaveLength(23);
      expect(categories.filter((category) => aliceIds.includes(category.id))).toEqual([]);
      expect(categories.flatMap((category) => category.tags)).toEqual([]);
    }
    const rules = await requestV1("GET", "/classification-rules", { cookie: bob.cookie });
    expect(rules.status).toBe(200);
    expect(await rules.json()).toEqual([]);
  });

  test("the 6 paths answer 405 to the 19 methods they do not serve", async () => {
    const unserved: [string, string[]][] = [
      ["/categories", ["PUT", "PATCH", "DELETE"]],
      [`/categories/${pets.id}`, ["GET", "POST", "PUT"]],
      [`/categories/${pets.id}/tags`, ["GET", "PUT", "PATCH", "DELETE"]],
      [`/tags/${vet.id}`, ["GET", "POST", "PUT"]],
      ["/classification-rules", ["PUT", "PATCH", "DELETE"]],
      [`/classification-rules/${rule.id}`, ["GET", "POST", "PUT"]],
    ];
    const pairs = unserved.flatMap(([path, methods]) => methods.map((method) => ({ path, method })));
    expect(pairs).toHaveLength(19);

    for (const { path, method } of pairs) {
      const response = await requestV1(method, path, { cookie: alice.cookie });
      expect({ path, method, status: response.status, body: await response.json() }).toEqual({
        path,
        method,
        status: 405,
        body: METHOD_NOT_ALLOWED_BODY,
      });
    }
  });

  test("every success body has exactly the keys of the contract", async () => {
    const send = async (method: string, path: string, body?: unknown) => {
      const response = await requestV1(method, path, { cookie: alice.cookie, body });
      expect({ method, path, ok: response.ok }).toEqual({ method, path, ok: true });
      return await response.json();
    };
    const expectKeys = (answer: unknown, keys: string[]) => {
      const record = answer as Record<string, unknown>;
      expect(Object.keys(record).sort()).toEqual([...keys].sort());
      expect(record.created_at).toMatch(ISO_TIMESTAMP);
      expect(record.updated_at).toMatch(ISO_TIMESTAMP);
    };

    const categories = (await send("GET", "/categories")) as Record<string, unknown>[];
    expect(categories).toHaveLength(24);
    for (const category of categories) {
      expectKeys(category, CATEGORY_KEYS);
    }
    const listedTags = categories.flatMap((category) => category.tags as Record<string, unknown>[]);
    expect(listedTags).toHaveLength(1);
    expectKeys(listedTags[0], TAG_KEYS);
    const rules = (await send("GET", "/classification-rules")) as Record<string, unknown>[];
    expect(rules).toHaveLength(1);
    expectKeys(rules[0], RULE_KEYS);

    expectKeys(await send("POST", "/categories", { name: "Casa", kind: "expense" }), CATEGORY_KEYS);
    expectKeys(await send("PATCH", `/categories/${pets.id}`, { name: "Bichos" }), CATEGORY_KEYS);
    expectKeys(await send("POST", `/categories/${pets.id}/tags`, { name: "Ração" }), TAG_KEYS);
    expectKeys(await send("PATCH", `/tags/${vet.id}`, { name: "Vet" }), TAG_KEYS);
    expectKeys(await send("POST", "/classification-rules", { text: "cobasi", category_id: pets.id }), RULE_KEYS);
    expectKeys(await send("PATCH", `/classification-rules/${rule.id}`, { text: "pet shop" }), RULE_KEYS);

    for (const path of [`/classification-rules/${rule.id}`, `/tags/${vet.id}`, `/categories/${pets.id}`]) {
      const response = await requestV1("DELETE", path, { cookie: alice.cookie });
      expect({ path, status: response.status, body: await response.text() }).toEqual({ path, status: 204, body: "" });
    }
    const archived = await categoryNamed(alice, "Bichos");
    expect(archived.archived_at).toMatch(ISO_TIMESTAMP);
    expect(archived.tags.find((tag) => tag.id === vet.id)?.archived_at).toMatch(ISO_TIMESTAMP);
  });

  test("a PATCH with no body or an empty one answers 200 and leaves the record unchanged on the 3 routes", async () => {
    const records = [
      { path: `/categories/${pets.id}`, expected: { ...pets, tags: [vet] } },
      { path: `/tags/${vet.id}`, expected: vet },
      { path: `/classification-rules/${rule.id}`, expected: rule },
    ];
    const before = await storedRows();

    for (const { path, expected } of records) {
      for (const body of [undefined, {}]) {
        const response = await requestV1("PATCH", path, { cookie: alice.cookie, body });
        expect({ path, status: response.status, body: await response.json() }).toEqual({
          path,
          status: 200,
          body: expected,
        });
      }
    }

    expect(await storedRows()).toEqual(before);
  });
});
