import { randomUUID } from "node:crypto";
import { accountsPage, newAccount, newNumber } from "../pluggy/probeClient";
import { pluggyFakeRequests } from "../utils";
import type { PluggyFakeAnswer } from "../utils";
import { DOWN, UNREACHABLE, World, add, connectionOf, itemAnswer, jsonOf, refusal } from "./support";
import type { Credentials } from "./support";

type Account = ReturnType<typeof newAccount>;

const UPDATED = itemAnswer("UPDATED");
const UPDATING = itemAnswer("UPDATING");
const NEEDS_PERSON = itemAnswer("WAITING_USER_INPUT");
const ENDED = itemAnswer("LOGIN_ERROR", { executionStatus: "USER_AUTHORIZATION_EXPIRED" });
const NOT_FOUND = refusal(404, "ITEM_NOT_FOUND");
const REPEATED = {
  status: 409,
  body: { name: "pluggy_bank_repeated", message: "Esse banco já está conectado", status_code: 409 },
};

const checking = (number: unknown = newNumber()) => newAccount("CHECKING_ACCOUNT", { number });
const savings = (number: unknown = newNumber()) => newAccount("SAVINGS_ACCOUNT", { number });
const card = (number: unknown = newNumber().slice(0, 4)) => newAccount("CREDIT_CARD", { type: "CREDIT", number });
const unknown = (number: unknown = newNumber()) => newAccount("SOMETHING_NEW", { number });

const world = new World();
let credentials: Credentials;

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  credentials = await world.connect(world.ana);
});

const addBank = async (accounts: Account[] = [], item = UPDATED) =>
  await world.addBank(world.ana, credentials, { item, accounts });

const atPluggy = (accounts: Account[], item: PluggyFakeAnswer = UPDATED): string => {
  const itemId = randomUUID();
  world.pluggyHasItem(credentials, itemId, item, accountsPage(accounts));
  return itemId;
};

const pluggyNowSays = (itemId: string, item: PluggyFakeAnswer, accounts: Account[] = []) =>
  world.pluggyHasItem(credentials, itemId, item, accountsPage(accounts));

const addAgain = async (itemId: string) => await jsonOf(await add(world.ana, itemId));

const rowOf = async (id: string) =>
  (await world.client.query("SELECT * FROM pluggy_items WHERE id = $1", [id])).rows[0];

const storedAccounts = async (id: string) =>
  (await world.client.query("SELECT kind, number FROM pluggy_item_accounts WHERE item_id = $1 ORDER BY kind", [id]))
    .rows as { kind: string; number: string }[];

const numbersOf = async (id: string) => (await storedAccounts(id)).map(({ number }) => number).sort();

const update = async (id: string, change: string) =>
  await world.client.query(`UPDATE pluggy_items SET ${change} WHERE id = $1`, [id]);

const remove = async (id: string) => await update(id, "removed_at = now()");
const makeNeedy = async (id: string) => await update(id, "attention_reason = 'authorization_expired'");

const listed = async () =>
  (await connectionOf(world.ana)).body.items as { id: string; pluggy_item_id: string; attention_reason: string }[];

const allRows = async () => ({
  banks: await world.bankRows(world.ana),
  accounts: (await world.client.query("SELECT * FROM pluggy_item_accounts ORDER BY item_id, kind, number")).rows,
});

const notifications = async () =>
  (await world.client.query("SELECT kind, subject, data FROM notifications ORDER BY created_at, subject")).rows;

const attention = (id: string, reason: string) => ({
  kind: "bank_attention",
  subject: `${id}:${reason}`,
  data: { reason },
});

const paths = () => pluggyFakeRequests().map(({ method, path }) => `${method} ${path}`);

describe("the same account, the same bank", () => {
  test("C51 banks that share an account that counts are the same bank", async () => {
    const [number, digits] = [newNumber(), newNumber().slice(0, 4)];
    for (const [first, second] of [
      [[checking(number)], [checking(number)]],
      [[checking(), checking(number), savings()], [checking(number)]],
      [[card(digits)], [card(digits)]],
      [
        [checking(null), card(digits)],
        [checking(), card(digits)],
      ],
    ] as [Account[], Account[]][]) {
      await world.client.query("DELETE FROM pluggy_items");
      await addBank(first);

      expect(await addAgain(atPluggy(second))).toMatchObject(REPEATED);
    }
  });

  test("C52 banks that share nothing that counts are two banks", async () => {
    const [number, digits] = [newNumber(), newNumber().slice(0, 4)];
    for (const [first, second] of [
      [[checking(number)], [savings(number)]],
      [[checking(number)], [checking(`${number}0`)]],
      [
        [checking(), card(digits)],
        [checking(), card(digits)],
      ],
      [[checking(null)], [checking(null)]],
      [[unknown(number)], [unknown(number)]],
    ] as [Account[], Account[]][]) {
      await world.client.query("DELETE FROM pluggy_items");
      await addBank(first);

      expect((await addAgain(atPluggy(second))).status).toBe(201);
      expect(await listed()).toHaveLength(2);
    }
  });

  test("C53 a healthy bank keeps the kind and number of its accounts", async () => {
    const accounts = [checking(), savings(), card(), checking(null), unknown()];

    const { id } = await addBank(accounts);

    expect(await storedAccounts(id)).toEqual([
      { kind: "checking", number: accounts[0]?.number },
      { kind: "credit_card", number: accounts[2]?.number },
      { kind: "savings", number: accounts[1]?.number },
    ]);
    expect((await rowOf(id)).accounts_checked_at).not.toBeNull();
  });

  test("two cards that end alike are stored once", async () => {
    const digits = newNumber().slice(0, 4);
    const { id } = await addBank([card(digits), card(digits)]);

    expect(await storedAccounts(id)).toEqual([{ kind: "credit_card", number: digits }]);
  });

  test("C54 a bank with nothing to compare is still marked as compared", async () => {
    for (const accounts of [[], [unknown()]]) {
      const { id } = await addBank(accounts);

      expect((await rowOf(id)).accounts_checked_at).not.toBeNull();
      expect(await storedAccounts(id)).toEqual([]);
    }
  });
});

describe("what an add asks of Pluggy", () => {
  test("C65 an add that matches nothing reads only the new item", async () => {
    await addBank([checking()]);
    await addBank([savings()]);
    const itemId = atPluggy([checking()]);

    expect((await addAgain(itemId)).status).toBe(201);

    expect(paths()).toEqual(["POST /auth", `GET /items/${itemId}`, `GET /accounts?itemId=${itemId}`]);
  });

  test("C66 an item that is not healthy has no accounts read", async () => {
    for (const item of [NEEDS_PERSON, UPDATING]) {
      const itemId = atPluggy([checking()], item);

      expect((await addAgain(itemId)).status).toBe(201);
      expect(paths()).toEqual(["POST /auth", `GET /items/${itemId}`]);
    }
  });
});

describe("a new item of a bank stored as Healthy", () => {
  test("C67 a bank connected twice is refused while the first one is alive", async () => {
    const account = checking();
    const first = await addBank([account]);
    for (const item of [UPDATED, itemAnswer("OUTDATED")]) {
      pluggyNowSays(first.itemId, item, [account]);
      const before = await allRows();
      const itemId = atPluggy([account]);

      expect(await addAgain(itemId)).toMatchObject(REPEATED);

      expect(paths().filter((path) => path.includes(first.itemId))).toEqual([`GET /items/${first.itemId}`]);
      expect((await listed()).map(({ id }) => id)).toEqual([first.id]);
      expect(await allRows()).toEqual(before);
    }
  });

  test("C68 a new item takes the place of a bank that died since", async () => {
    const [shared, own] = [checking(), savings()];
    const first = await addBank([shared]);
    pluggyNowSays(first.itemId, ENDED);
    const itemId = atPluggy([shared, own]);

    expect(await addAgain(itemId)).toMatchObject({
      status: 201,
      body: { id: first.id, pluggy_item_id: itemId, attention_reason: null },
    });

    const { banks } = await allRows();
    expect(banks).toHaveLength(1);
    expect(banks[0]).toMatchObject({ id: first.id, pluggy_item_id: itemId, attention_reason: null });
    expect(await numbersOf(first.id)).toEqual([shared.number, own.number].sort());
    expect(await notifications()).toEqual([attention(first.id, "authorization_expired")]);
  });

  test("C69 a new item takes the place of a bank Pluggy no longer knows", async () => {
    const account = checking();
    const first = await addBank([account]);
    pluggyNowSays(first.itemId, NOT_FOUND);

    expect(await addAgain(atPluggy([account]))).toMatchObject({ status: 201, body: { id: first.id } });
    expect(await notifications()).toEqual([attention(first.id, "item_unknown")]);
  });

  test("C70 a first bank that does not answer leaves everything as it was", async () => {
    const account = checking();
    const first = await addBank([account]);
    pluggyNowSays(first.itemId, DOWN);
    const before = await allRows();

    expect(await addAgain(atPluggy([account]))).toMatchObject({ status: 503, body: UNREACHABLE });

    expect(await allRows()).toEqual(before);
    expect(await notifications()).toEqual([]);
  });

  test("C71 another person's bank is never compared", async () => {
    const account = checking();
    await world.addBank(world.bob, await world.connect(world.bob), { accounts: [account] });
    const before = await world.bankRows(world.bob);

    expect((await addAgain(atPluggy([account]))).status).toBe(201);
    expect(await world.bankRows(world.bob)).toEqual(before);
  });

  test("C72 a live bank wins over a removed one", async () => {
    const [one, other] = [checking(), savings()];
    const gone = await addBank([other]);
    await remove(gone.id);
    await addBank([one]);
    const before = await allRows();

    expect(await addAgain(atPluggy([one, other]))).toMatchObject(REPEATED);
    expect(await allRows()).toEqual(before);
  });
});

describe("a new item of a bank that is gone", () => {
  test("C73 a new item takes the row of a removed or needy bank", async () => {
    for (const leave of [remove, makeNeedy]) {
      const [shared, old, own] = [checking(), savings(), savings()];
      const first = await addBank([shared, old]);
      await leave(first.id);
      const total = await world.count("pluggy_items");
      const itemId = atPluggy([shared, own]);

      expect(await addAgain(itemId)).toMatchObject({ status: 201, body: { id: first.id, pluggy_item_id: itemId } });

      expect(await rowOf(first.id)).toMatchObject({
        pluggy_item_id: itemId,
        removed_at: null,
        attention_reason: null,
        failing_since: null,
      });
      expect(await numbersOf(first.id)).toEqual([shared.number, own.number].sort());
      expect(await world.count("pluggy_items")).toBe(total);
    }
  });

  test("C74 needs attention comes first, then the bank added last", async () => {
    for (const [first, last, taken] of [
      [makeNeedy, remove, "first"],
      [remove, remove, "last"],
      [makeNeedy, makeNeedy, "last"],
    ] as const) {
      const [one, other] = [checking(), savings()];
      const banks = { first: await addBank([one]), last: await addBank([other]) };
      await first(banks.first.id);
      await last(banks.last.id);

      expect(await addAgain(atPluggy([one, other]))).toMatchObject({ status: 201, body: { id: banks[taken].id } });
    }
  });
});

test("C142 a new item that is two older banks leaves one live bank", async () => {
  const [x, y] = [checking(), savings()];
  const a = await addBank([x]);
  const b = await addBank([y]);
  await makeNeedy(a.id);
  await makeNeedy(b.id);
  const itemId = atPluggy([x, y]);

  expect(await addAgain(itemId)).toMatchObject({ status: 201, body: { id: b.id, pluggy_item_id: itemId } });
  expect((await rowOf(a.id)).removed_at).not.toBeNull();

  for (const old of [a, b]) {
    pluggyNowSays(old.itemId, UPDATED, [x, y]);
    expect(await addAgain(old.itemId)).toMatchObject(REPEATED);
    expect((await listed()).map(({ id }) => id)).toEqual([b.id]);
  }
});

describe("a bank whose accounts wait to be compared", () => {
  test("C75 a bank saved before its accounts can be read waits to be compared", async () => {
    const fresh = await addBank([checking()], UPDATING);
    expect((await rowOf(fresh.id)).accounts_checked_at).toBeNull();
    expect(await storedAccounts(fresh.id)).toEqual([]);

    const restored = await addBank([checking()]);
    await remove(restored.id);
    pluggyNowSays(restored.itemId, UPDATING);
    expect((await addAgain(restored.itemId)).status).toBe(201);
    expect((await rowOf(restored.id)).accounts_checked_at).toBeNull();
  });

  test("C76 a late comparison refuses the second copy and removes it", async () => {
    const account = checking();
    const first = await addBank([account]);
    const second = await addBank([], UPDATING);
    pluggyNowSays(second.itemId, UPDATED, [account]);

    expect(await addAgain(second.itemId)).toMatchObject(REPEATED);

    expect((await rowOf(second.id)).removed_at).not.toBeNull();
    expect((await listed()).map(({ id }) => id)).toEqual([first.id]);
  });

  test("C77 a late comparison takes the older bank's row", async () => {
    const nothing = async () => undefined;
    for (const [leave, now] of [
      [remove, UPDATED],
      [makeNeedy, UPDATED],
      [nothing, ENDED],
    ] as const) {
      const account = checking();
      const first = await addBank([account]);
      await leave(first.id);
      pluggyNowSays(first.itemId, now);
      const second = await addBank([], UPDATING);
      pluggyNowSays(second.itemId, UPDATED, [account]);

      expect(await addAgain(second.itemId)).toMatchObject({
        status: 200,
        body: { id: first.id, pluggy_item_id: second.itemId },
      });
      expect(await rowOf(second.id)).toBeUndefined();
    }
  });

  test("C78 a late comparison that finds nothing marks the bank as compared", async () => {
    await addBank([checking()]);
    for (const accounts of [[checking()], []]) {
      const { itemId, id } = await addBank([], UPDATING);
      pluggyNowSays(itemId, UPDATED, accounts);

      expect(await addAgain(itemId)).toMatchObject({ status: 200, body: { id } });
      expect(await numbersOf(id)).toEqual(accounts.map(({ number }) => number));
      expect((await rowOf(id)).accounts_checked_at).not.toBeNull();
    }
  });

  test("C105 a bank found dead on the way writes its own notification", async () => {
    const account = checking();
    const dead = await addBank([account]);
    pluggyNowSays(dead.itemId, ENDED);
    const late = await addBank([], UPDATING);
    pluggyNowSays(late.itemId, UPDATED, [account]);
    expect((await addAgain(late.itemId)).status).toBe(200);
    expect(await notifications()).toEqual([attention(dead.id, "authorization_expired")]);

    await world.client.query("DELETE FROM notifications");
    const { restored, copy, now } = await removedBankWithACopy();
    pluggyNowSays(copy.itemId, ENDED);
    pluggyNowSays(restored.itemId, UPDATED, now);
    expect((await addAgain(restored.itemId)).status).toBe(201);
    expect(await notifications()).toEqual([attention(copy.id, "authorization_expired")]);
    expect((await rowOf(copy.id)).removed_at).not.toBeNull();
  });
});

// `restored` was compared with one account and removed, `copy` was then added with another, and Pluggy now gives
// `restored` both accounts: two rows of one bank, each of which may hold history.
const removedBankWithACopy = async () => {
  const now = [checking(), savings()] as const;
  const restored = await addBank([now[1]]);
  await remove(restored.id);
  const copy = await addBank([now[0]]);
  return { restored, copy, now: [...now] };
};

describe("a removed bank added again", () => {
  test("C79 a removed bank added again is the same bank", async () => {
    const account = checking();
    const { itemId, id } = await addBank([account]);
    for (const [item, reason] of [
      [UPDATED, null],
      [NEEDS_PERSON, "bank_needs_person"],
    ] as const) {
      await remove(id);
      pluggyNowSays(itemId, item, [account]);

      expect(await addAgain(itemId)).toMatchObject({ status: 201, body: { id, attention_reason: reason } });
      expect((await rowOf(id)).removed_at).toBeNull();
      expect(await world.count("pluggy_items")).toBe(1);
    }
  });

  test("C80 a removed bank stays removed when a live copy exists", async () => {
    const account = checking();
    const first = await addBank([], UPDATING);
    await remove(first.id);
    await addBank([account]);
    pluggyNowSays(first.itemId, UPDATED, [account]);
    const before = await allRows();

    expect(await addAgain(first.itemId)).toMatchObject(REPEATED);
    expect(await allRows()).toEqual(before);
  });

  test("C81 a restored bank keeps its row and retires the needy copy", async () => {
    const { restored, copy, now } = await removedBankWithACopy();
    pluggyNowSays(copy.itemId, NEEDS_PERSON);
    expect((await addAgain(copy.itemId)).status).toBe(200);
    pluggyNowSays(restored.itemId, UPDATED, now);

    expect(await addAgain(restored.itemId)).toMatchObject({ status: 201, body: { id: restored.id } });

    expect(await numbersOf(restored.id)).toEqual(now.map(({ number }) => number).sort());
    expect((await rowOf(copy.id)).removed_at).not.toBeNull();
    expect((await listed()).map(({ id }) => id)).toEqual([restored.id]);
  });

  test("C131 a restored bank keeps its accounts and waits to be compared", async () => {
    for (const item of [UPDATING, NEEDS_PERSON]) {
      const { itemId, id } = await addBank([checking(), card()]);
      const before = await storedAccounts(id);
      expect(before).toHaveLength(2);
      await remove(id);
      pluggyNowSays(itemId, item);

      expect(await addAgain(itemId)).toMatchObject({ status: 201, body: { id } });
      expect(await storedAccounts(id)).toEqual(before);
      expect((await rowOf(id)).accounts_checked_at).toBeNull();
    }
  });

  test("C132 a restored bank with no account stays compared", async () => {
    const { itemId, id } = await addBank([]);
    const { accounts_checked_at } = await rowOf(id);
    await remove(id);
    pluggyNowSays(itemId, UPDATING);

    expect((await addAgain(itemId)).status).toBe(201);
    expect((await rowOf(id)).accounts_checked_at).toEqual(accounts_checked_at);

    pluggyNowSays(itemId, UPDATED);
    expect((await addAgain(itemId)).status).toBe(200);
    expect(paths().filter((path) => path.includes("/accounts"))).toEqual([]);
  });

  test("a restored bank that was compared with no account never gives its row away", async () => {
    const account = checking();
    const broker = await addBank([]);
    await remove(broker.id);
    const other = await addBank([account]);
    await makeNeedy(other.id);
    pluggyNowSays(broker.itemId, UPDATED, [account]);

    expect(await addAgain(broker.itemId)).toMatchObject({ status: 201, body: { id: broker.id } });
    expect((await rowOf(other.id)).removed_at).not.toBeNull();
  });

  test("C133 a restored bank compared late keeps its row and nothing is deleted", async () => {
    const nothing = async () => undefined;
    for (const [leave, answer, status] of [
      [makeNeedy, UPDATED, 200],
      [remove, UPDATED, 200],
      [nothing, ENDED, 200],
      [nothing, UPDATED, 409],
    ] as const) {
      const { restored, copy, now } = await removedBankWithACopy();
      pluggyNowSays(restored.itemId, UPDATING);
      expect((await addAgain(restored.itemId)).status).toBe(201);
      await leave(copy.id);
      pluggyNowSays(copy.itemId, answer);
      pluggyNowSays(restored.itemId, UPDATED, now);
      const total = await world.count("pluggy_items");

      const added = await addAgain(restored.itemId);

      expect(added.status).toBe(status);
      expect(await world.count("pluggy_items")).toBe(total);
      if (status === 200) {
        expect(added.body.id).toBe(restored.id);
        expect(await numbersOf(restored.id)).toEqual(now.map(({ number }) => number).sort());
        expect((await rowOf(copy.id)).removed_at).not.toBeNull();
      } else {
        expect((await rowOf(restored.id)).removed_at).not.toBeNull();
        expect(await numbersOf(restored.id)).toEqual([now[1]?.number]);
        expect((await rowOf(copy.id)).removed_at).toBeNull();
      }
    }
  });

  test("C134 a bank refused as repeated is compared again when it is added again", async () => {
    const refusedCopy = async () => {
      await world.client.query("DELETE FROM pluggy_items");
      const account = checking();
      const first = await addBank([account]);
      const second = await addBank([], UPDATING);
      pluggyNowSays(second.itemId, UPDATED, [account]);
      expect((await addAgain(second.itemId)).status).toBe(409);
      expect((await rowOf(second.id)).accounts_checked_at).toBeNull();
      expect(await storedAccounts(second.id)).toEqual([]);
      world.publish();
      return { first, second };
    };

    const { first, second } = await refusedCopy();
    expect(await addAgain(second.itemId)).toMatchObject(REPEATED);
    expect(paths().filter((path) => path.includes("/accounts"))).toHaveLength(1);

    await makeNeedy(first.id);
    expect(await addAgain(second.itemId)).toMatchObject({
      status: 201,
      body: { id: first.id, pluggy_item_id: second.itemId },
    });
    expect(await rowOf(second.id)).toBeUndefined();
    expect((await listed()).map(({ id }) => id)).toEqual([first.id]);

    const again = await refusedCopy();
    await remove(again.first.id);
    expect((await addAgain(again.second.itemId)).status).toBe(201);
    expect((await listed()).map(({ pluggy_item_id }) => pluggy_item_id)).toEqual([again.second.itemId]);
  });
});

test("C82 two copies added at once are one bank ten times in a row", async () => {
  for (let round = 0; round < 10; round += 1) {
    await world.client.query("DELETE FROM pluggy_items");
    const account = checking();
    const copies = [atPluggy([account]), atPluggy([account])];

    const answers = await Promise.all(copies.map(addAgain));

    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(answers.find(({ status }) => status === 409)).toMatchObject(REPEATED);
    expect(await world.count("pluggy_items")).toBe(1);
  }
});
