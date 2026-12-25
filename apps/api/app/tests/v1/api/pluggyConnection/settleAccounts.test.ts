import { randomUUID } from "node:crypto";
import pluggyConnectionModel from "api/v1/pluggyConnection/model";
import type { ComparableAccount, FreshOutcome } from "api/v1/pluggyConnection/types";
import { createClient } from "infra/database/database";
import { newNumber } from "../pluggy/probeClient";
import type { SignedInPerson } from "../utils";
import { World } from "./support";

type Stored = { reason?: string; removed?: boolean; checked?: boolean; accounts?: ComparableAccount[] };

const world = new World();

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  await world.client.query("INSERT INTO pluggy_connections (user_id) SELECT id FROM users");
});

const checking = (): ComparableAccount => ({ kind: "checking", number: newNumber() });

const store = async (
  { reason, removed = false, checked = true, accounts = [] }: Stored,
  person: SignedInPerson = world.ana,
): Promise<string> => {
  const { rows } = await world.client.query(
    `INSERT INTO pluggy_items (connection_id, pluggy_item_id, attention_reason, removed_at, accounts_checked_at)
    SELECT id, $2, $3, CASE WHEN $4 THEN now() END, CASE WHEN $5 THEN now() END
    FROM pluggy_connections WHERE user_id = $1
    RETURNING id`,
    [person.id, randomUUID(), reason ?? null, removed, checked],
  );
  for (const { kind, number } of accounts) {
    await world.client.query("INSERT INTO pluggy_item_accounts (item_id, kind, number) VALUES ($1, $2, $3)", [
      rows[0].id,
      kind,
      number,
    ]);
  }
  return rows[0].id;
};

const rowOf = async (id: string) =>
  (await world.client.query("SELECT * FROM pluggy_items WHERE id = $1", [id])).rows[0];

const accountsOf = async (id: string) =>
  (await world.client.query("SELECT kind, number FROM pluggy_item_accounts WHERE item_id = $1", [id])).rows;

const settle = async (itemId: string, accounts: ComparableAccount[], outcomes: Record<string, FreshOutcome> = {}) => {
  await world.client.query("BEGIN");
  const comparedWith = Object.entries(outcomes).map(([id, outcome]) => ({ itemId: id, outcome }));
  const settled = await pluggyConnectionModel.settleAccounts({ itemId, accounts, comparedWith }, world.client);
  await world.client.query("COMMIT");
  return settled;
};

describe("a bank never compared before", () => {
  test("C83 settleAccounts repeated for a match that is alive", async () => {
    for (const [stored, outcome] of [
      [{}, "healthy"],
      [{}, "try_later"],
      [{ reason: "bank_needs_person" }, "healthy"],
    ] as [Stored, FreshOutcome][]) {
      const accounts = [checking()];
      const match = await store({ ...stored, accounts });
      const itemId = await store({ checked: false });

      expect((await settle(itemId, accounts, { [match]: outcome })).answer).toBe("repeated");
      expect((await rowOf(itemId)).removed_at).not.toBeNull();
      expect((await rowOf(match)).removed_at).toBeNull();
    }
  });

  test("C84 settleAccounts unreadable for a match nobody could read", async () => {
    for (const isRead of [true, false]) {
      const accounts = [checking()];
      const match = await store({ accounts });
      const itemId = await store({ checked: false });

      expect((await settle(itemId, accounts, isRead ? { [match]: "no_answer" } : {})).answer).toBe("unreadable");
      expect(await rowOf(itemId)).toMatchObject({ accounts_checked_at: null, removed_at: null });
      expect(await accountsOf(itemId)).toEqual([]);
    }
  });

  test("C85 settleAccounts replaced for a match that is gone", async () => {
    for (const [stored, outcome] of [
      [{ removed: true }, undefined],
      [{}, "person_must_act"],
      [{ reason: "authorization_expired" }, undefined],
    ] as [Stored, FreshOutcome | undefined][]) {
      const [shared, own] = [checking(), checking()];
      const match = await store({ ...stored, accounts: [shared] });
      const itemId = await store({ checked: false });
      const { pluggy_item_id } = await rowOf(itemId);

      const settled = await settle(itemId, [shared, own], outcome && { [match]: outcome });

      expect(settled).toEqual({ answer: "replaced", id: match });
      expect(await rowOf(match)).toMatchObject({ pluggy_item_id, removed_at: null, attention_reason: null });
      expect(await accountsOf(match)).toHaveLength(2);
      expect(await rowOf(itemId)).toBeUndefined();
    }
  });

  test("C86 settleAccounts kept for a bank that matches nothing", async () => {
    await store({ accounts: [checking()] });
    const accounts = [checking()];
    const itemId = await store({ checked: false });

    expect((await settle(itemId, accounts)).answer).toBe("kept");
    expect(await accountsOf(itemId)).toEqual(accounts);
    expect((await rowOf(itemId)).accounts_checked_at).not.toBeNull();
  });

  test("C87 settleAccounts kept for a broker with nothing to compare", async () => {
    const number = newNumber();
    for (const accounts of [[], [{ kind: "checking", number: null }], [{ kind: "unknown", number }]]) {
      const itemId = await store({ checked: false });

      expect((await settle(itemId, accounts as ComparableAccount[])).answer).toBe("kept");
      expect(await accountsOf(itemId)).toEqual([]);
      expect((await rowOf(itemId)).accounts_checked_at).not.toBeNull();
    }
  });

  test("C88 settleAccounts is never blocked by a bank that shares nothing", async () => {
    const accounts = [checking()];
    const silent = await store({ accounts: [checking()] });
    await store({ accounts: [checking()] });
    await store({ accounts: [] });
    await store({ accounts }, world.bob);
    const itemId = await store({ checked: false });

    expect((await settle(itemId, accounts, { [silent]: "no_answer" })).answer).toBe("kept");
  });

  test("C89 settleAccounts prefers repeated, then unreadable, then replaced", async () => {
    for (const [one, other, answer] of [
      [{ fresh: "healthy" }, { fresh: "no_answer" }, "repeated"],
      [{ fresh: "healthy" }, { removed: true }, "repeated"],
      [{ fresh: "no_answer" }, { removed: true }, "unreadable"],
      [{}, { fresh: "person_must_act" }, "unreadable"],
    ] as [Stored & { fresh?: FreshOutcome }, Stored & { fresh?: FreshOutcome }, string][]) {
      const accounts = [checking(), checking()];
      const outcomes: Record<string, FreshOutcome> = {};
      for (const [index, { fresh, ...stored }] of [one, other].entries()) {
        const id = await store({ ...stored, accounts: accounts.slice(index, index + 1) });
        if (fresh) {
          outcomes[id] = fresh;
        }
      }
      const itemId = await store({ checked: false });

      expect((await settle(itemId, accounts, outcomes)).answer).toBe(answer);
    }
  });

  test("C90 settleAccounts writes in its caller's transaction and locks the connection", async () => {
    const accounts = [checking()];
    const itemId = await store({ checked: false });
    const before = await rowOf(itemId);
    const other = createClient();
    await other.connect();
    try {
      await world.client.query("BEGIN");
      await pluggyConnectionModel.settleAccounts({ itemId, accounts, comparedWith: [] }, world.client);
      await expect(
        other.query("SELECT id FROM pluggy_connections WHERE user_id = $1 FOR UPDATE NOWAIT", [world.ana.id]),
      ).rejects.toMatchObject({ code: "55P03" });
      await world.client.query("ROLLBACK");
    } finally {
      await other.end();
    }

    expect(await rowOf(itemId)).toEqual(before);
    expect(await accountsOf(itemId)).toEqual([]);
  });

  test("C136 settleAccounts answers with exactly answer and id", async () => {
    const accounts = [checking()];
    const older = await store({ accounts, reason: "authorization_expired" });
    const first = await store({ checked: false });
    expect(await settle(first, accounts)).toEqual({ answer: "replaced", id: older });

    const second = await store({ checked: false });
    expect(await settle(second, [checking()])).toEqual({ answer: "kept", id: second });

    const third = await store({ checked: false });
    expect(await settle(third, accounts)).toEqual({ answer: "unreadable", id: third });
    expect(await settle(third, accounts, { [older]: "healthy" })).toEqual({ answer: "repeated", id: third });
  });

  test("a bank removed or erased meanwhile is not brought back", async () => {
    const accounts = [checking()];
    await store({ accounts, removed: true });
    for (const itemId of [await store({ checked: false, removed: true }), randomUUID()]) {
      await expect(settle(itemId, accounts)).rejects.toMatchObject({ name: "pluggy_connection_changed" });
      await world.client.query("ROLLBACK");
    }
    expect(await world.count("pluggy_items WHERE removed_at IS NULL")).toBe(0);
  });
});

test("C135 settleAccounts keeps a restored bank and retires its match", async () => {
  for (const [stored, outcome] of [
    [{ reason: "bank_needs_person" }, undefined],
    [{ removed: true }, undefined],
    [{}, "person_must_act"],
    [{}, "healthy"],
  ] as [Stored, FreshOutcome | undefined][]) {
    const [shared, own] = [checking(), checking()];
    const match = await store({ ...stored, accounts: [shared] });
    const itemId = await store({ checked: false, accounts: [own] });
    const total = await world.count("pluggy_items");

    const settled = await settle(itemId, [shared, own], outcome && { [match]: outcome });

    expect(await world.count("pluggy_items")).toBe(total);
    if (outcome === "healthy") {
      expect(settled).toEqual({ answer: "repeated", id: itemId });
      continue;
    }
    expect(settled).toEqual({ answer: "kept", id: itemId });
    expect(await accountsOf(itemId)).toEqual(expect.arrayContaining([shared, own]));
    expect(await accountsOf(itemId)).toHaveLength(2);
    expect((await rowOf(itemId)).accounts_checked_at).not.toBeNull();
    expect((await rowOf(match)).removed_at).not.toBeNull();
  }
});
