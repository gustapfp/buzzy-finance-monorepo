import { Client } from "pg";
import { createClient, DB_POOL } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import type { CategoryResponseBody, TagResponseBody } from "api/v1/categories/types";
import classificationRuleModel from "api/v1/classification-rules/model";
import type { RuleResponseBody } from "api/v1/classification-rules/types";
import {
  applyMigrations,
  categoryNamed,
  cleanDatabase,
  createdRecord,
  requestV1,
  signInNewPerson,
  TestPerson,
} from "../utils";

let client: Client;
let alice: TestPerson;
let food: CategoryResponseBody;
let transport: CategoryResponseBody;
let delivery: TagResponseBody;

const RULES = "/classification-rules";

const createdRule = (text: string, category: CategoryResponseBody, tag?: TagResponseBody, person = alice) =>
  createdRecord<RuleResponseBody>(person, RULES, { text, category_id: category.id, tag_id: tag?.id });

const send = async (method: string, path: string, body?: unknown) => {
  const response = await requestV1(method, path, { cookie: alice.cookie, body });
  expect(response.status).toBe(method === "DELETE" ? 204 : 200);
};

const match = (description: string) => classificationRuleModel.matchRule(alice.id, description);

const answer = (category: CategoryResponseBody, tag: TagResponseBody | null = null) => ({
  category_id: category.id,
  tag_id: tag?.id ?? null,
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
  food = await categoryNamed(alice, "Alimentação");
  transport = await categoryNamed(alice, "Transporte");
  delivery = await createdRecord<TagResponseBody>(alice, `/categories/${food.id}/tags`, { name: "Delivery" });
});

describe("matchRule", () => {
  test("matchRule answers the rule whose text the description contains, or null", async () => {
    const bob = await signInNewPerson(client, "bob");
    await createdRule("ifood", await categoryNamed(bob, "Alimentação"), undefined, bob);
    const trips = await createdRecord<TagResponseBody>(alice, `/categories/${transport.id}/tags`, { name: "Viagens" });
    await createdRule("pão de açúcar", food);
    await createdRule("uber", transport, trips);
    await createdRule("99%", transport);
    await createdRule("a_b", transport);

    expect(await match("PAO  DE ACUCAR LJ 12")).toEqual(answer(food));
    expect(await match("UBER *TRIP")).toEqual(answer(transport, trips));
    for (const description of ["", "PADARIA DO ZE", "IFOOD", "99 TAXI", "AXB"]) {
      expect({ description, match: await match(description) }).toEqual({ description, match: null });
    }
    expect(await match("DESCONTO 99% HOJE")).toEqual(answer(transport));
  });

  test("the longest matching text wins, then the rule created last, and an edit changes only later calls", async () => {
    const leisure = await categoryNamed(alice, "Lazer");
    const travel = await categoryNamed(alice, "Viagem");

    const firstUber = await createdRule("uber", transport);
    const lastUberEats = await createdRule("uber eats", food);
    expect(await match("UBER EATS SAO PAULO")).toEqual(answer(food));

    await send("DELETE", `${RULES}/${firstUber.id}`);
    const uber = await createdRule("uber", transport);
    expect(await match("UBER EATS SAO PAULO")).toEqual(answer(food));

    await send("DELETE", `${RULES}/${lastUberEats.id}`);
    expect(await match("UBER EATS SAO PAULO")).toEqual(answer(transport));

    await createdRule("trip", travel);
    expect(await match("UBER TRIP")).toEqual(answer(travel));
    await send("PATCH", `${RULES}/${uber.id}`, { category_id: leisure.id });
    expect(await match("UBER TRIP")).toEqual(answer(travel));

    const beforeTheEdit = await match("UBER VIAGENS");
    await send("PATCH", `${RULES}/${uber.id}`, { text: "99app" });
    expect(beforeTheEdit).toEqual(answer(leisure));
    expect(await match("UBER TRIP")).toEqual(answer(travel));
    expect(await match("UBER VIAGENS")).toBeNull();
  });

  test("a rule sleeps while its category is archived and answers again when it is restored", async () => {
    await createdRule("uber eats", food, delivery);
    await createdRule("uber", transport);
    await createdRule("ifood", food);
    expect(await match("UBER EATS")).toEqual(answer(food, delivery));

    await send("DELETE", `/tags/${delivery.id}`);
    expect(await match("UBER EATS")).toEqual(answer(food));

    await send("DELETE", `/categories/${food.id}`);
    expect(await match("UBER EATS")).toEqual(answer(transport));
    expect(await match("IFOOD")).toBeNull();

    await send("PATCH", `/categories/${food.id}`, { archived: false });
    await send("PATCH", `/tags/${delivery.id}`, { archived: false });
    expect(await match("UBER EATS")).toEqual(answer(food, delivery));
    expect(await match("IFOOD")).toEqual(answer(food));
  });

  test("a rule created while its category is being archived never answers with it", async () => {
    for (let index = 0; index < 10; index += 1) {
      const name = `Projeto ${index}`;
      const category = await createdRecord<CategoryResponseBody>(alice, "/categories", { name, kind: "expense" });
      const { cookie } = alice;

      const [archived, rule, tag] = await Promise.all([
        requestV1("DELETE", `/categories/${category.id}`, { cookie }),
        requestV1("POST", RULES, { cookie, body: { text: name, category_id: category.id } }),
        requestV1("POST", `/categories/${category.id}/tags`, { cookie, body: { name: "Etapa" } }),
      ]);

      expect(archived.status).toBe(204);
      expect([201, 422]).toContain(rule.status);
      expect([201, 409]).toContain(tag.status);
      expect(await match(name)).toBeNull();
    }
  });
});
