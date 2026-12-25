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
  EMAIL_REFUSED_BODY,
  inviteUser,
  NOT_INVITED_BODY,
  requestV1,
  signInNewPerson,
  signUp,
  TestPerson,
} from "../utils";

const ENGLISH_WORDS =
  "the, this, these, not, already, valid, please, fix, field, fields, try, again, provided, found, check".split(", ");
const PORTUGUESE_WORDS = (
  "o, os, e, não, já, uma, um, de, do, da, com, para, está, essa, esse, esta, este, outra, outro, tente, escolha, " +
  "campo, campos, nome, categoria, etiqueta, regra"
).split(", ");

const isPortuguese = (sentence: string): boolean => {
  const words = sentence.toLowerCase().split(/[^\p{L}]+/u);
  return words.some((word) => PORTUGUESE_WORDS.includes(word)) && !words.some((word) => ENGLISH_WORDS.includes(word));
};

let client: Client;
let alice: TestPerson;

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

describe("error bodies", () => {
  test("every refusal of the feature carries its stable name and a Portuguese message and action", async () => {
    const send = (method: string, path: string, body?: unknown) =>
      requestV1(method, path, { cookie: alice.cookie, body });
    const food = await categoryNamed(alice, "Alimentação");
    const leisure = await categoryNamed(alice, "Lazer");
    const travel = await categoryNamed(alice, "Viagem");
    const transfer = await categoryNamed(alice, "Entre minhas contas");
    const foodTags = `/categories/${food.id}/tags`;
    const delivery = await createdRecord<TagResponseBody>(alice, foodTags, { name: "Delivery" });
    const fair = await createdRecord<TagResponseBody>(alice, foodTags, { name: "Feira" });
    const rule = await createdRecord<RuleResponseBody>(alice, "/classification-rules", {
      text: "ifood",
      category_id: food.id,
    });
    await createdRecord<CategoryResponseBody>(alice, "/categories", { name: "Pets", kind: "expense" });
    await send("DELETE", `/categories/${travel.id}`);
    await send("DELETE", `/tags/${fair.id}`);

    const refusals: [number, string, string, string, unknown?, string?][] = [
      [404, "not_found_error", "PATCH", `/categories/${randomUUID()}`, { name: "X" }],
      [404, "not_found_error", "PATCH", `/tags/${randomUUID()}`, { name: "X" }],
      [404, "not_found_error", "PATCH", `/classification-rules/${randomUUID()}`, { text: "uber" }],
      [409, "conflict_error", "POST", "/categories", { name: "pets", kind: "expense" }],
      [409, "conflict_error", "POST", foodTags, { name: "delivery" }],
      [409, "conflict_error", "POST", "/classification-rules", { text: "IFOOD", category_id: food.id }],
      [409, "conflict_error", "PATCH", `/categories/${leisure.id}`, { kind: "income" }],
      [409, "conflict_error", "PATCH", `/tags/${delivery.id}`, { category_id: leisure.id }],
      [409, "conflict_error", "DELETE", `/categories/${transfer.id}`],
      [409, "conflict_error", "POST", `/categories/${travel.id}/tags`, { name: "Hotel" }],
      [409, "archived_name_conflict", "POST", "/categories", { name: "viagem", kind: "expense" }],
      [409, "archived_name_conflict", "POST", foodTags, { name: "feira" }],
      [422, "validation_error", "POST", "/categories", { name: "", kind: "expense" }, "name"],
      [422, "validation_error", "POST", "/categories", { name: "X", kind: "saving" }, "kind"],
      [422, "validation_error", "PATCH", `/categories/${leisure.id}`, { archived: true }, "archived"],
      [422, "validation_error", "POST", foodTags, { name: "" }, "name"],
      [422, "validation_error", "POST", "/classification-rules", { text: "ub", category_id: food.id }, "text"],
      [422, "validation_error", "PATCH", `/classification-rules/${rule.id}`, { category_id: "x" }, "category_id"],
      [422, "validation_error", "PATCH", `/classification-rules/${rule.id}`, { tag_id: "x" }, "tag_id"],
    ];
    expect(refusals).toHaveLength(19);

    for (const [status, name, method, path, body, field = ""] of refusals) {
      const response = await send(method, path, body);
      const answer = (await response.json()) as Record<string, string>;
      const cause = `${method} ${path} ${JSON.stringify(body)}: ${JSON.stringify(answer)}`;

      expect({ cause, status: response.status, body: answer }).toEqual({
        cause,
        status,
        body: { name, message: expect.stringContaining(field), action: expect.any(String), status_code: status },
      });
      expect({ cause, message: isPortuguese(answer.message ?? ""), action: isPortuguese(answer.action ?? "") }).toEqual(
        { cause, message: true, action: true },
      );
      if (name === "archived_name_conflict") {
        expect(`${answer.message} ${answer.action}`).toMatch(/restaur/i);
      }
    }
  });

  test("the routes that already exist keep their English error bodies", async () => {
    const emailInUse = await signUp({ username: "other", email: alice.email, password: "SecurePass!123" });
    expect(emailInUse.status).toBe(422);
    expect(await emailInUse.text()).toBe(JSON.stringify(EMAIL_REFUSED_BODY));

    const notInvited = await signUp({ username: "other", email: "not-an-email", password: "SecurePass!123" });
    expect(notInvited.status).toBe(403);
    expect(await notInvited.text()).toBe(JSON.stringify(NOT_INVITED_BODY));

    const invitation = await inviteUser("not-an-email");
    expect(invitation.status).toBe(422);
    expect(await invitation.text()).toBe(JSON.stringify(EMAIL_REFUSED_BODY));
  });
});
