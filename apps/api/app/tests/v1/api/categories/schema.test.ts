import { Client } from "pg";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import { applyMigrations, cleanDatabase } from "../utils";

let client: Client;

const insert = async (table: string, row: Record<string, unknown>): Promise<string> => {
  const columns = Object.keys(row);
  const result = await client.query(
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(", ")})
     RETURNING id`,
    Object.values(row),
  );
  return result.rows[0].id;
};

const refusalOf = async (table: string, row: Record<string, unknown>): Promise<string> => {
  try {
    await insert(table, row);
  } catch (err) {
    return (err as { code: string }).code;
  }
  return "accepted";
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
});

describe("categories schema", () => {
  test("the schema refuses what the plan forbids and every key into categories or tags deletes in cascade", async () => {
    const tables = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    const names = tables.rows.map((row) => row.table_name);
    expect(names).toEqual(expect.arrayContaining(["categories", "tags", "classification_rules"]));
    expect(names).not.toContain("category_templates");

    const user_id = await insert("users", { username: "alice", email: "alice@test.com" });
    const kind = "expense";
    const food = await insert("categories", { user_id, kind, name: "A", name_key: "a", origin_key: "origin" });
    const archived_at = new Date();
    const leisure = await insert("categories", { user_id, kind, name: "B", name_key: "b", archived_at });
    expect(await refusalOf("categories", { user_id, kind, name: "C", name_key: "c" })).toBe("accepted");

    const delivery = await insert("tags", { category_id: food, name: "D", name_key: "d" });
    const rule = { user_id, text: "Ifood", text_key: "ifood", category_id: food, tag_id: delivery };
    await insert("classification_rules", rule);

    const refusals = {
      origin: await refusalOf("categories", { user_id, kind, name: "E", name_key: "e", origin_key: "origin" }),
      name: await refusalOf("categories", { user_id, kind, name: "a", name_key: "a" }),
      archivedName: await refusalOf("categories", { user_id, kind, name: "b", name_key: "b" }),
      tagName: await refusalOf("tags", { category_id: food, name: "d", name_key: "d" }),
      ruleText: await refusalOf("classification_rules", { ...rule, tag_id: null }),
      kind: await refusalOf("categories", { user_id, kind: "saving", name: "F", name_key: "f" }),
      tagOfAnother: await refusalOf("classification_rules", { ...rule, text_key: "uber", category_id: leisure }),
    };
    expect(refusals).toEqual({
      origin: "23505",
      name: "23505",
      archivedName: "23505",
      tagName: "23505",
      ruleText: "23505",
      kind: "23514",
      tagOfAnother: "23503",
    });

    const pairKey = await client.query(`
      SELECT array_agg(attribute.attname::text ORDER BY attribute.attname) AS columns
      FROM pg_index
      JOIN pg_attribute attribute ON attribute.attrelid = pg_index.indrelid AND attribute.attnum = ANY(pg_index.indkey)
      WHERE pg_index.indrelid = 'tags'::regclass AND pg_index.indisunique
      GROUP BY pg_index.indexrelid
    `);
    expect(pairKey.rows).toContainEqual({ columns: ["category_id", "id"] });

    const foreignKeys = await client.query(`
      SELECT confrelid::regclass::text AS target, confdeltype AS on_delete
      FROM pg_constraint
      WHERE contype = 'f' AND confrelid IN ('categories'::regclass, 'tags'::regclass)
    `);
    expect(new Set(foreignKeys.rows.map((row) => row.target))).toEqual(new Set(["categories", "tags"]));
    expect(foreignKeys.rows.filter((row) => row.on_delete !== "c")).toEqual([]);

    await client.query("DELETE FROM categories WHERE id = $1", [food]);
    expect((await client.query("SELECT id FROM tags")).rows).toEqual([]);
    expect((await client.query("SELECT id FROM classification_rules")).rows).toEqual([]);
  });
});
