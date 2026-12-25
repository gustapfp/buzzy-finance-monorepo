import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pluggyFakeRequests, setPluggyFake } from "../utils";
import type { PluggyAnswerBody, PluggyFakeAnswer } from "../utils";
import {
  API_ROOT,
  Probe,
  accountsPage,
  gatewayFields,
  logLines,
  newAccount,
  newKey,
  newNumber,
  newPerson,
  openSession,
  stateOf,
} from "./probeClient";
import type { Person } from "./probeClient";

const NO_ANSWER = { outcome: "no_answer" };
const HTML = "<html></html>";
const refusal = (status: number, codeDescription: string) => ({
  status,
  body: { code: status, codeDescription, message: "Refused" },
});
const busy = (retryAfter?: string): PluggyAnswerBody => ({
  status: 429,
  ...(retryAfter !== undefined && { headers: { "Retry-After": retryAfter } }),
  body: {},
});

let probe: Probe;

beforeAll(async () => {
  probe = await Probe.open();
});

afterAll(async () => {
  await probe.close();
});

const startRead = async (answer: PluggyFakeAnswer, person: Person = newPerson()) => {
  const session = await openSession(probe, person);
  setPluggyFake({ clients: stateOf(person, { accounts: answer }) });
  await probe.run("sent");
  return await probe.run("readAccounts", session, person.itemId);
};

const readAccounts = async (answer: PluggyFakeAnswer, person?: Person) =>
  await probe.resultOf(await startRead(answer, person));

describe("readAccounts", () => {
  test("C55 readAccounts sends one GET with itemId and maps the three kinds", async () => {
    const person = newPerson();
    const accounts = [
      newAccount("CHECKING_ACCOUNT"),
      newAccount("SAVINGS_ACCOUNT"),
      newAccount("CREDIT_CARD", { type: "CREDIT" }),
    ];

    const result = await readAccounts(accountsPage(accounts), person);

    const kinds = ["checking", "savings", "credit_card"];
    expect(result).toEqual({
      outcome: "healthy",
      accounts: accounts.map(({ id, number, name }, index) => ({ id, kind: kinds[index], number, name })),
    });
    expect((await probe.run("sent")).map(({ url }) => url)).toEqual([
      `https://api.pluggy.ai/accounts?itemId=${person.itemId}`,
    ]);
    const requests = pluggyFakeRequests();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: "GET", path: `/accounts?itemId=${person.itemId}`, body: null });
    expect(requests[0]?.headers["x-api-key"]).toBe(person.apiKey);
  });

  test("C56 readAccounts reads every page", async () => {
    const person = newPerson();
    const [first, second] = [newAccount("CHECKING_ACCOUNT"), newAccount("SAVINGS_ACCOUNT")];

    const { outcome, accounts } = await readAccounts(
      [accountsPage([first], { totalPages: 2 }), accountsPage([second], { page: 2, totalPages: 2 })],
      person,
    );

    expect(outcome).toBe("healthy");
    expect((accounts as { id: string }[]).map(({ id }) => id)).toEqual([first.id, second.id]);
    const queries = pluggyFakeRequests().map(({ path }) => [...new URL(path, "http://fake").searchParams]);
    expect(queries).toEqual([
      [["itemId", person.itemId]],
      [
        ["itemId", person.itemId],
        ["page", "2"],
      ],
    ]);
  });

  test("C57 readAccounts tells an unknown item from a refused key", async () => {
    for (const answer of [
      refusal(400, "INVALID_PARAMETERS"),
      refusal(403, "SOMETHING_NEW"),
      refusal(404, "ITEM_NOT_FOUND"),
      { status: 404, body: HTML },
    ]) {
      expect(await readAccounts(answer)).toEqual({ outcome: "person_must_act", reason: "item_unknown" });
    }
    for (const answer of [{ status: 401, body: {} }, refusal(403, "CLIENT_IP_NOT_ALLOWED")]) {
      expect(await readAccounts(answer)).toEqual(NO_ANSWER);
    }
  });

  test("C58 readAccounts never gives a partial list", async () => {
    const page = accountsPage([newAccount("CHECKING_ACCOUNT")], { totalPages: 2 });
    for (const answer of [
      [page, { status: 500, body: {} }],
      { status: 200, body: { page: 1, total: 0, totalPages: 1 } },
      { status: 200, body: { page: 1, total: 0, totalPages: 1, results: {} } },
      { status: 200, body: { results: [newAccount("CHECKING_ACCOUNT")] } },
      { status: 200, body: HTML },
    ]) {
      expect(await readAccounts(answer)).toEqual(NO_ANSWER);
    }
  });

  test("C59 readAccounts accepts odd accounts", async () => {
    expect(await readAccounts(accountsPage([]))).toEqual({ outcome: "healthy", accounts: [] });

    const odd = [
      newAccount("CHECKING_ACCOUNT", { number: null }),
      newAccount("CHECKING_ACCOUNT", { number: undefined }),
      newAccount("CHECKING_ACCOUNT", { number: "" }),
      newAccount("SOMETHING_NEW"),
    ];
    expect(await readAccounts(accountsPage(odd))).toMatchObject({
      outcome: "healthy",
      accounts: [
        { kind: "checking", number: null },
        { kind: "checking", number: null },
        { kind: "checking", number: null },
        { kind: "unknown", number: odd[3]?.number },
      ],
    });
  });

  test("C60 readAccounts waits and gives up as the other calls do", async () => {
    await probe.run("freezeClock", Date.now());
    try {
      const waited = await startRead([busy("60"), accountsPage([])]);
      await probe.run("tick", 59_999);
      expect(await probe.peek(waited)).toEqual({ state: "pending" });
      expect(pluggyFakeRequests()).toHaveLength(1);
      await probe.run("tick", 1);
      expect(await probe.resultOf(waited)).toEqual({ outcome: "healthy", accounts: [] });
      expect(pluggyFakeRequests()).toHaveLength(2);

      const twice = await startRead(busy("1"));
      await probe.run("tick", 1000);
      expect(await probe.resultOf(twice)).toEqual(NO_ANSWER);
      await probe.run("tick", 120_000);
      expect(pluggyFakeRequests()).toHaveLength(2);

      const noHeader = await startRead([busy(), accountsPage([])]);
      expect(await probe.resultOf(noHeader)).toEqual(NO_ANSWER);
      await probe.run("tick", 120_000);
      expect(pluggyFakeRequests()).toHaveLength(1);

      const silent = await startRead({ fault: "hang" });
      await probe.run("tick", 29_999);
      expect(await probe.peek(silent)).toEqual({ state: "pending" });
      await probe.run("tick", 1);
      expect(await probe.resultOf(silent)).toEqual(NO_ANSWER);
      expect(pluggyFakeRequests().map(({ aborted }) => aborted)).toEqual([true]);
    } finally {
      await probe.run("releaseClock");
    }

    for (const answer of [...[500, 502, 503].map((status) => ({ status, body: {} })), { fault: "network" as const }]) {
      expect(await readAccounts(answer)).toEqual(NO_ANSWER);
      expect(pluggyFakeRequests()).toHaveLength(1);
    }
    for (const body of [null, [], '"text"', "", { results: null }, { totalPages: 1, results: [null, 7, "text"] }]) {
      for (const status of [200, 404]) {
        const settled = await probe.peek(await startRead({ status, body }));
        expect({ status, body, state: settled.state }).toEqual({ status, body, state: "resolved" });
      }
    }
  });

  test("C61 readAccounts logs one line and no account number", async () => {
    const person = newPerson();
    const account = newAccount("CHECKING_ACCOUNT");
    const page = accountsPage([account], { totalPages: 2 });
    const [operation, no_answer] = ["read_accounts", "no_answer"];
    const cases: [PluggyFakeAnswer, object[]][] = [
      [accountsPage([account]), []],
      [[page, { status: 500, body: page.body }], [{ operation, outcome: no_answer, http_status: 500 }]],
      [{ fault: "network" }, [{ operation, outcome: no_answer }]],
      [
        refusal(404, "ITEM_NOT_FOUND"),
        [
          {
            operation,
            outcome: "person_must_act",
            reason: "item_unknown",
            http_status: 404,
            pluggy_code: "ITEM_NOT_FOUND",
          },
        ],
      ],
    ];
    for (const [answer, lines] of cases) {
      await probe.output();
      await readAccounts(answer, person);
      const output = await probe.output();

      expect(logLines(output).map(gatewayFields)).toEqual(lines);
      for (const hidden of [account.number, person.itemId, person.apiKey]) {
        expect(output).not.toContain(hidden);
      }
    }
  });
});

test("C62 the fake serves accounts from its state", async () => {
  const person = newPerson();
  const [first, second] = [accountsPage([newAccount("CHECKING_ACCOUNT")]), accountsPage([])];
  await openSession(probe, person);
  const get = async (query: string, key?: string) => {
    const headers: Record<string, string> = key === undefined ? {} : { "X-API-KEY": key };
    const { status, body } = await probe.run("fetch", `https://api.pluggy.ai/accounts${query}`, { headers });
    return { status, body: JSON.parse(body) as Record<string, unknown> };
  };
  const query = `?itemId=${person.itemId}`;

  setPluggyFake({ clients: stateOf(person, { accounts: first }) });
  expect(await get(query, person.apiKey)).toEqual(first);
  expect(await get(query, person.apiKey)).toEqual(first);
  setPluggyFake({ clients: stateOf(person, { accounts: [first, second] }) });
  expect(await get(query, person.apiKey)).toEqual(first);
  expect(await get(`${query}&page=2`, person.apiKey)).toEqual(second);

  expect((await get(query)).status).toBe(401);
  expect((await get(query, newKey())).status).toBe(401);
  for (const refused of ["", "?itemId=abc", `${query}&status=x`]) {
    expect(await get(refused, person.apiKey)).toMatchObject({
      status: 400,
      body: { codeDescription: "INVALID_PARAMETERS" },
    });
  }
  expect((await get(`?itemId=${randomUUID()}`, person.apiKey)).status).toBe(404);
});

test("C64 no account number is written in the tests", () => {
  const written = /["'`]\d{5,}-\d{1,2}["'`]/;
  expect(JSON.stringify(newNumber())).toMatch(written);

  const files = readdirSync(join(API_ROOT, "app", "tests"), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  expect(files.length).toBeGreaterThan(10);
  expect(files.filter((file) => written.test(readFileSync(file, "utf8")))).toEqual([]);
});
