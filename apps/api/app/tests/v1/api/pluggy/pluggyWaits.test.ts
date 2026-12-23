import { pluggyFakeRequests } from "../utils";
import type { PluggyFakeAnswer, PluggyFakeStep } from "../utils";
import { OPERATIONS, Probe, goodAnswer, newPerson, prepareCall, startCall } from "./probeClient";

const NO_ANSWER = { outcome: "no_answer" };
const busy = (retryAfter?: string): PluggyFakeStep => ({
  status: 429,
  headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
  body: { code: 429, codeDescription: "TOO_MANY_REQUESTS", message: "Slow down" },
});

let probe: Probe;

beforeAll(async () => {
  probe = await Probe.open();
});

afterAll(async () => {
  await probe.close();
});

describe("a busy or silent Pluggy, on a controlled clock", () => {
  let startedAt = 0;
  let realMilliseconds = 0;
  let measured = 0;

  beforeEach(async () => {
    startedAt = performance.now();
    await probe.run("freezeClock", Date.now());
  });

  afterEach(async () => {
    await probe.run("answerWith", "none");
    await probe.run("releaseClock");
    realMilliseconds += performance.now() - startedAt;
    measured += 1;
  });

  test("both calls wait the full 60 seconds and send the same request once more", async () => {
    for (const operation of OPERATIONS) {
      const person = newPerson();
      const call = await startCall(operation, probe, person, [busy("60"), goodAnswer(operation, person)]);
      await probe.run("tick", 59_999);
      expect(pluggyFakeRequests()).toHaveLength(1);
      expect(await probe.peek(call)).toEqual({ state: "pending" });

      await probe.run("tick", 1);
      const [first, second, ...others] = pluggyFakeRequests();
      expect(others).toEqual([]);
      expect(first).toBeDefined();
      expect(second).toEqual(first);
      expect(await probe.resultOf(call)).toHaveProperty("outcome", "healthy");
    }
  });

  test("Retry-After 0 is sent again at once", async () => {
    for (const operation of OPERATIONS) {
      const person = newPerson();
      const call = await startCall(operation, probe, person, [busy("0"), goodAnswer(operation, person)]);

      expect(await probe.resultOf(call)).toHaveProperty("outcome", "healthy");
      expect(pluggyFakeRequests()).toHaveLength(2);
    }
  });

  test("the answer after the wait decides the outcome", async () => {
    const call = await startCall("authenticate", probe, newPerson(), [
      busy("5"),
      { status: 401, body: { code: 401, codeDescription: "CLIENT_SECRET_EXPIRED", message: "Expired" } },
    ]);
    await probe.run("tick", 5000);

    expect(await probe.resultOf(call)).toEqual({ outcome: "person_must_act", reason: "secret_expired" });
  });

  test("a second 429 is no_answer after two requests", async () => {
    for (const operation of OPERATIONS) {
      const call = await startCall(operation, probe, newPerson(), busy("1"));
      await probe.run("tick", 1000);
      expect(await probe.resultOf(call)).toEqual(NO_ANSWER);
      await probe.run("tick", 120_000);

      expect(pluggyFakeRequests()).toHaveLength(2);
    }
  });

  test.each<[string, string | undefined]>([
    ["61", "61"],
    ["absent", undefined],
    ["as an HTTP date", "Wed, 23 Dec 2026 12:00:00 GMT"],
    ["1.5", "1.5"],
    ["-1", "-1"],
  ])("Retry-After %s is not waited", async (_, retryAfter) => {
    for (const operation of OPERATIONS) {
      const person = newPerson();
      const call = await startCall(operation, probe, person, [busy(retryAfter), goodAnswer(operation, person)]);
      expect(await probe.resultOf(call)).toEqual(NO_ANSWER);
      await probe.run("tick", 120_000);

      expect(pluggyFakeRequests()).toHaveLength(1);
    }
  });

  test("an answer at 29 seconds is used", async () => {
    for (const operation of OPERATIONS) {
      const person = newPerson();
      const start = await prepareCall(operation, probe, person, goodAnswer(operation, person));
      await probe.run("answerWith", "late", 29_000);
      const call = await start();
      await probe.run("tick", 28_999);
      expect(await probe.peek(call)).toEqual({ state: "pending" });
      await probe.run("tick", 1);

      expect(await probe.resultOf(call)).toHaveProperty("outcome", "healthy");
      await probe.run("answerWith", "none");
    }
  });

  test("silence is aborted at 30 seconds and is no_answer", async () => {
    for (const operation of OPERATIONS) {
      const call = await startCall(operation, probe, newPerson(), { fault: "hang" });
      await probe.run("tick", 29_999);
      expect(await probe.peek(call)).toEqual({ state: "pending" });
      expect(pluggyFakeRequests().map(({ aborted }) => aborted)).toEqual([false]);

      await probe.run("tick", 1);
      expect(await probe.resultOf(call)).toEqual(NO_ANSWER);
      expect(pluggyFakeRequests().map(({ aborted }) => aborted)).toEqual([true]);
    }
  });

  test("the request after a wait gets its own 30 seconds", async () => {
    for (const operation of OPERATIONS) {
      const call = await startCall(operation, probe, newPerson(), [busy("60"), { fault: "hang" }]);
      await probe.run("tick", 60_000);
      await probe.run("tick", 29_999);
      expect(await probe.peek(call)).toEqual({ state: "pending" });
      expect(pluggyFakeRequests().map(({ aborted }) => aborted)).toEqual([false, false]);

      await probe.run("tick", 1);
      expect(await probe.resultOf(call)).toEqual(NO_ANSWER);
      expect(pluggyFakeRequests().map(({ aborted }) => aborted)).toEqual([false, true]);
    }
  });

  test("a body that never ends is no_answer at 30 seconds", async () => {
    for (const operation of OPERATIONS) {
      const person = newPerson();
      const start = await prepareCall(operation, probe, person, goodAnswer(operation, person));
      await probe.run("answerWith", "endless");
      const call = await start();
      await probe.run("tick", 29_999);
      expect(await probe.peek(call)).toEqual({ state: "pending" });
      await probe.run("tick", 1);

      expect(await probe.resultOf(call)).toEqual(NO_ANSWER);
      await probe.run("answerWith", "none");
    }
  });

  test("a refusal whose body never ends does not blame the person", async () => {
    const refusal = { status: 404, body: { code: 404, codeDescription: "ITEM_NOT_FOUND", message: "Not found" } };
    const start = await prepareCall("read_item", probe, newPerson(), refusal);
    await probe.run("answerWith", "endless");
    const call = await start();
    await probe.run("tick", 30_000);

    expect(await probe.resultOf(call)).toEqual(NO_ANSWER);
  });

  test("the waits are proven in under 5 real seconds", () => {
    expect(measured).toBeGreaterThan(0);
    expect(realMilliseconds).toBeLessThan(5000);
  });
});

describe("a broken Pluggy", () => {
  const cut = (operation: string) => (operation === "authenticate" ? '{"apiKey":"abc' : '{"status":"UPDATED","exec');

  test.each<[string, (operation: string) => PluggyFakeAnswer]>([
    ["500", () => ({ status: 500, body: { status: "UPDATED", apiKey: "abc" } })],
    ["502", () => ({ status: 502, body: "<html></html>" })],
    ["503", () => ({ status: 503, body: {} })],
    ["503 with Retry-After 0", () => ({ status: 503, headers: { "Retry-After": "0" }, body: {} })],
    ["failed connection", () => ({ fault: "network" })],
    ["JSON cut in the middle", (operation) => ({ status: 200, body: cut(operation) })],
  ])("both calls take a %s as no_answer", async (_, answer) => {
    for (const operation of OPERATIONS) {
      const call = await startCall(operation, probe, newPerson(), answer(operation));

      expect(await probe.resultOf(call)).toEqual(NO_ANSWER);
      expect(pluggyFakeRequests()).toHaveLength(1);
    }
  });

  test("neither call ever rejects because of Pluggy", async () => {
    const bodies = [null, [], '"text"', { error: null }, {}, "", "<html></html>", { status: null, codeDescription: 7 }];
    const answers: PluggyFakeAnswer[] = [
      ...[200, 401, 404, 429].flatMap((status) => bodies.map((body) => ({ status, body }))),
      ...[204, 302, 307, 400, 403, 500, 502, 503].map((status) => ({ status })),
      { status: 200, body: { status: "UPDATED", error: "text", executionStatus: [], consentExpiresAt: {} } },
      [busy("0"), { fault: "network" }],
      { fault: "network" },
    ];
    for (const operation of OPERATIONS) {
      for (const answer of answers) {
        const call = await startCall(operation, probe, newPerson(), answer);
        const settled = await probe.peek(call);
        expect({ operation, answer, state: settled.state }).toEqual({ operation, answer, state: "resolved" });
      }
    }

    const unsendable = { ...newPerson(), apiKey: "not\na header" };
    const read = await startCall("read_item", probe, unsendable, goodAnswer("read_item", unsendable));
    expect(await probe.resultOf(read)).toEqual(NO_ANSWER);
  });
});
