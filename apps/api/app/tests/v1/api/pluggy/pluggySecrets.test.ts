import { pluggyFakeRequests, setPluggyFake } from "../utils";
import type { PluggyFakeAnswer } from "../utils";
import {
  OPERATIONS,
  Probe,
  credentialsOf,
  gatewayFields,
  goodAnswer,
  keyAnswer,
  logLines,
  newPerson,
  openSession,
  startCall,
  stateOf,
} from "./probeClient";
import type { Operation, Person } from "./probeClient";

let probe: Probe;

beforeAll(async () => {
  probe = await Probe.open();
});

afterAll(async () => {
  await probe.close();
});

beforeEach(async () => {
  await probe.output();
});

const refused = (status: number, codeDescription: unknown, message = "Refused") => ({
  status,
  body: { code: status, codeDescription, message },
});

const callAndLog = async (operation: Operation, answer: PluggyFakeAnswer, person: Person = newPerson()) => {
  const result = await probe.resultOf(await startCall(operation, probe, person, answer));
  const output = await probe.output();
  return { result, output, lines: logLines(output).map(gatewayFields) };
};

describe("the log line of a call", () => {
  test("an expired secret logs one line with five fields", async () => {
    const { lines } = await callAndLog("authenticate", refused(401, "CLIENT_SECRET_EXPIRED"));

    expect(lines).toEqual([
      {
        operation: "authenticate",
        outcome: "person_must_act",
        reason: "secret_expired",
        http_status: 401,
        pluggy_code: "CLIENT_SECRET_EXPIRED",
      },
    ]);
  });

  test("an unknown item logs one read_item line", async () => {
    const { lines } = await callAndLog("read_item", refused(404, "ITEM_NOT_FOUND"));

    expect(lines).toEqual([
      {
        operation: "read_item",
        outcome: "person_must_act",
        reason: "item_unknown",
        http_status: 404,
        pluggy_code: "ITEM_NOT_FOUND",
      },
    ]);
  });

  test("try_later logs one line without a reason", async () => {
    const { lines } = await callAndLog("read_item", { status: 200, body: { status: "OUTDATED" } });

    expect(lines).toEqual([{ operation: "read_item", outcome: "try_later", http_status: 200 }]);
  });

  test("a 500 that carries a status logs one line without item_status", async () => {
    const { lines } = await callAndLog("read_item", { status: 500, body: { status: "UPDATED" } });

    expect(lines).toEqual([{ operation: "read_item", outcome: "no_answer", http_status: 500 }]);
  });

  test("no answer at all logs one line without http_status or pluggy_code", async () => {
    for (const operation of OPERATIONS) {
      const failed = await callAndLog(operation, { fault: "network" });
      expect(failed.lines).toEqual([{ operation, outcome: "no_answer" }]);

      await probe.run("freezeClock", Date.now());
      try {
        const call = await startCall(operation, probe, newPerson(), { fault: "hang" });
        await probe.run("tick", 30_000);
        expect(await probe.resultOf(call)).toEqual({ outcome: "no_answer" });
      } finally {
        await probe.run("releaseClock");
      }
      expect(logLines(await probe.output()).map(gatewayFields)).toEqual([{ operation, outcome: "no_answer" }]);
    }
  });

  test("healthy logs nothing, even after a wait", async () => {
    for (const operation of OPERATIONS) {
      const person = newPerson();
      const direct = await callAndLog(operation, goodAnswer(operation, person), person);
      const busy = { status: 429, headers: { "Retry-After": "0" }, body: {} };
      const waited = await callAndLog(operation, [busy, goodAnswer(operation, person)], person);

      expect(pluggyFakeRequests()).toHaveLength(2);
      for (const { result, lines } of [direct, waited]) {
        expect(result).toHaveProperty("outcome", "healthy");
        expect(lines).toEqual([]);
      }
    }
  });

  test("pluggy_code is logged only when it looks like a code", async () => {
    const longest = "A0_Z".repeat(16);
    const logged = await callAndLog("authenticate", refused(401, longest));
    expect(logged.lines).toEqual([
      { operation: "authenticate", outcome: "no_answer", http_status: 401, pluggy_code: longest },
    ]);

    for (const code of [`${longest}A`, "CLIENT_KEYs", 12345]) {
      const { lines } = await callAndLog("authenticate", refused(401, code));
      expect(lines).toEqual([{ operation: "authenticate", outcome: "no_answer", http_status: 401 }]);
    }
  });
});

describe("what never leaves the gateway", () => {
  test("a secret echoed by Pluggy never reaches the output", async () => {
    const person = newPerson();
    const { output, lines } = await callAndLog(
      "authenticate",
      refused(401, person.clientSecret, `bad secret ${person.clientSecret}`),
      person,
    );

    expect(lines).toEqual([{ operation: "authenticate", outcome: "no_answer", http_status: 401 }]);
    expect(output).not.toContain(person.clientSecret);
    expect(output).not.toContain(person.clientId);
  });

  test("a secret, a key or an id that looks like a code is not logged either", async () => {
    const shout = (value: string) => value.toUpperCase().replace(/-/g, "_");
    const drawn = newPerson();
    const person = {
      clientId: shout(drawn.clientId),
      clientSecret: shout(drawn.clientSecret),
      apiKey: shout(drawn.apiKey),
      itemId: drawn.itemId,
    };
    for (const value of [person.clientSecret, person.clientId]) {
      const { output, lines } = await callAndLog("authenticate", refused(401, value), person);
      expect(lines).toHaveLength(1);
      expect(output).not.toContain(value);
    }
    const { output, lines } = await callAndLog("read_item", refused(401, `KEY_${person.apiKey}`), person);
    expect(lines).toHaveLength(1);
    expect(output).not.toContain(person.apiKey);
  });

  test("a failed read leaves no key and no item id in the output", async () => {
    const person = newPerson();
    const { output, lines } = await callAndLog("read_item", { fault: "network" }, person);

    expect(lines).toHaveLength(1);
    expect(output).not.toContain(person.apiKey);
    expect(output).not.toContain(person.itemId);

    const caught = await probe.run("fetchError", `https://api.pluggy.ai/items/${person.itemId}`, {
      headers: { "X-API-KEY": person.apiKey },
    });
    expect(caught).toContain(person.apiKey);
    expect(caught).toContain(person.itemId);
  });

  test("an unknown status that carries the key is not logged", async () => {
    const person = newPerson();
    const message = "A sentence only Pluggy wrote";
    const { output, lines } = await callAndLog(
      "read_item",
      { status: 200, body: { status: person.apiKey, executionStatus: person.itemId, message } },
      person,
    );

    expect(lines).toEqual([{ operation: "read_item", outcome: "no_answer", http_status: 200 }]);
    for (const hidden of [person.apiKey, person.itemId, message, person.clientId, person.clientSecret]) {
      expect(output).not.toContain(hidden);
    }
  });

  test("the session shows the key in none of the four views", async () => {
    const person = newPerson();
    const session = await openSession(probe, person);
    const views = await probe.run("sessionViews", session);

    expect(views).toHaveLength(4);
    for (const view of views) {
      expect(typeof view).toBe("string");
      expect(view).not.toContain(person.apiKey);
    }
    setPluggyFake({ clients: stateOf(person, { item: goodAnswer("read_item", person) }) });
    await probe.resultOf(await probe.run("readItem", session, person.itemId));
    expect(pluggyFakeRequests()[0]?.headers["x-api-key"]).toBe(person.apiKey);
  });

  test("no result holds the key or the secret", async () => {
    const person = newPerson();
    const echo = refused(401, "CLIENT_KEYS_UNAUTHORIZED", person.clientSecret);
    const calls = [
      await startCall("authenticate", probe, person, keyAnswer(person)),
      await startCall("authenticate", probe, person, echo),
      await startCall("read_item", probe, person, goodAnswer("read_item", person)),
      await startCall("read_item", probe, person, {
        status: 200,
        body: { status: "OUTDATED", consentExpiresAt: person.apiKey, message: person.apiKey },
      }),
      await startCall("read_item", probe, person, refused(404, person.apiKey, person.apiKey)),
    ];
    for (const call of calls) {
      const views = await probe.run("resultViews", call);
      expect(views).toHaveLength(2);
      for (const view of views) {
        expect(view).toContain("outcome");
        expect(view).not.toContain(person.apiKey);
        expect(view).not.toContain(person.clientSecret);
      }
    }
  });

  test("a redirect is never followed", async () => {
    const person = newPerson();
    setPluggyFake({ clients: stateOf(person, { item: goodAnswer("read_item", person) }) });
    await probe.run("sent");
    const session = await probe.run("authenticate", credentialsOf(person));
    await probe.resultOf(await probe.run("readItem", session, person.itemId));
    const redirects = (await probe.run("sent")).map(({ redirect }) => redirect);
    expect(redirects).toHaveLength(2);
    for (const redirect of redirects) {
      expect(["manual", "error"]).toContain(redirect);
    }

    const location = { status: 307, headers: { Location: "https://example.com/auth" } };
    const { result } = await callAndLog("authenticate", location);
    expect(result).toEqual({ outcome: "no_answer" });
    expect(pluggyFakeRequests()).toHaveLength(1);
  });
});
