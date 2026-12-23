import { randomUUID } from "node:crypto";
import { pluggyFakeRequests, setPluggyFake } from "../utils";
import type { PluggyFakeAnswer } from "../utils";
import {
  Probe,
  credentialsOf,
  goodAnswer,
  keyAnswer,
  logLines,
  newPerson,
  openSession,
  startCall,
  stateOf,
} from "./probeClient";

const PAST = "2020-01-01T00:00:00.000Z";
const FUTURE = "2099-01-01T03:00:00.000Z";
const NO_ANSWER = { outcome: "no_answer" };
const refusal = (status: number, codeDescription: string) => ({
  status,
  body: { code: status, codeDescription, message: "Refused" },
});
const HTML = "<html><body>Bad gateway</body></html>";

let probe: Probe;

beforeAll(async () => {
  probe = await Probe.open();
});

afterAll(async () => {
  await probe.close();
});

const authenticate = async (auth: PluggyFakeAnswer) =>
  await probe.resultOf(await startCall("authenticate", probe, newPerson(), auth));

const readAnswer = async (answer: PluggyFakeAnswer) =>
  await probe.resultOf(await startCall("read_item", probe, newPerson(), answer));

const readItem = async (body: unknown) => await readAnswer({ status: 200, body });

const personMustAct = (reason: string, consentExpiresAt: string | null = null) => ({
  outcome: "person_must_act",
  reason,
  consentExpiresAt,
});

describe("authenticate", () => {
  test("authenticate sends exactly the client id and secret to POST /auth", async () => {
    const person = newPerson();
    await probe.run("sent");
    await startCall("authenticate", probe, person, keyAnswer(person));

    expect((await probe.run("sent")).map(({ url }) => url)).toEqual(["https://api.pluggy.ai/auth"]);
    const requests = pluggyFakeRequests();
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request).toMatchObject({ method: "POST", path: "/auth" });
    expect(request?.headers["content-type"]).toBe("application/json");
    expect(request?.headers).not.toHaveProperty("x-api-key");
    expect(JSON.parse(request?.body ?? "")).toEqual(credentialsOf(person));
  });

  test("authenticate 200 with an apiKey is healthy with a session", async () => {
    const person = newPerson();
    const call = await startCall("authenticate", probe, person, keyAnswer(person));

    expect(await probe.resultOf(call)).toHaveProperty("outcome", "healthy");
    expect(await probe.run("resultKeys", call)).toEqual(["outcome", "session"]);
  });

  test("authenticate 401 CLIENT_SECRET_EXPIRED is secret_expired", async () => {
    expect(await authenticate(refusal(401, "CLIENT_SECRET_EXPIRED"))).toEqual({
      outcome: "person_must_act",
      reason: "secret_expired",
    });
  });

  test.each([
    [401, "CLIENT_KEYS_UNAUTHORIZED"],
    [401, "CLIENT_DISABLED"],
    [400, "INVALID_PARAMETERS"],
  ])("authenticate %i %s is secret_refused", async (status, code) => {
    expect(await authenticate(refusal(status, code))).toEqual({ outcome: "person_must_act", reason: "secret_refused" });
  });

  test.each<[string, PluggyFakeAnswer]>([
    ["403 CLIENT_IP_NOT_ALLOWED", refusal(403, "CLIENT_IP_NOT_ALLOWED")],
    ["401 SOMETHING_NEW", refusal(401, "SOMETHING_NEW")],
    ["401 without JSON", { status: 401, body: HTML }],
    ["400 SOMETHING_NEW", refusal(400, "SOMETHING_NEW")],
    ["403 SOMETHING_NEW", refusal(403, "SOMETHING_NEW")],
    ["500", { status: 500, body: {} }],
    ["200 with an empty object", { status: 200, body: {} }],
    ["200 with an empty apiKey", { status: 200, body: { apiKey: "" } }],
    ["200 with HTML", { status: 200, body: HTML }],
    ["400 CLIENT_KEYS_UNAUTHORIZED", refusal(400, "CLIENT_KEYS_UNAUTHORIZED")],
    ["401 INVALID_PARAMETERS", refusal(401, "INVALID_PARAMETERS")],
    ["403 CLIENT_SECRET_EXPIRED", refusal(403, "CLIENT_SECRET_EXPIRED")],
    ["201 with an apiKey", { status: 201, body: { apiKey: "issued" } }],
  ])("authenticate %s is no_answer", async (_, answer) => {
    expect(await authenticate(answer)).toEqual(NO_ANSWER);
    expect(pluggyFakeRequests()).toHaveLength(1);
  });

  test("one session serves three reads with one POST /auth", async () => {
    const person = newPerson();
    setPluggyFake({ clients: stateOf(person, { item: goodAnswer("read_item", person) }) });
    const session = await probe.run("authenticate", credentialsOf(person));
    for (let read = 0; read < 3; read += 1) {
      expect(await probe.resultOf(await probe.run("readItem", session, person.itemId))).toHaveProperty(
        "outcome",
        "healthy",
      );
    }

    const requests = pluggyFakeRequests();
    expect(requests.map(({ method }) => method)).toEqual(["POST", "GET", "GET", "GET"]);
    expect(requests.slice(1).map(({ headers }) => headers["x-api-key"])).toEqual(Array(3).fill(person.apiKey));
  });

  test("no key is kept between two calls of authenticate", async () => {
    const person = newPerson();
    setPluggyFake({ clients: stateOf(person) });
    await probe.resultOf(await probe.run("authenticate", credentialsOf(person)));
    await probe.resultOf(await probe.run("authenticate", credentialsOf(person)));

    expect(pluggyFakeRequests().map(({ method, path }) => [method, path])).toEqual([
      ["POST", "/auth"],
      ["POST", "/auth"],
    ]);
  });

  test("two people reading at once never share a key", async () => {
    const [ana, bia] = [newPerson(), newPerson()];
    setPluggyFake({
      clients: {
        ...stateOf(ana, { item: { status: 200, body: { status: "UPDATED" } } }),
        ...stateOf(bia, { item: { status: 200, body: { status: "OUTDATED" } } }),
      },
    });
    const anaSession = await probe.run("authenticate", credentialsOf(ana));
    const biaSession = await probe.run("authenticate", credentialsOf(bia));
    await probe.run("freezeClock", Date.now());
    await probe.run("answerWith", "late", 1000);
    try {
      const anaRead = await probe.run("readItem", anaSession, ana.itemId);
      const biaRead = await probe.run("readItem", biaSession, bia.itemId);
      expect([await probe.peek(anaRead), await probe.peek(biaRead)]).toEqual([
        { state: "pending" },
        { state: "pending" },
      ]);
      await probe.run("tick", 1000);

      expect(await probe.resultOf(anaRead)).toHaveProperty("outcome", "healthy");
      expect(await probe.resultOf(biaRead)).toHaveProperty("outcome", "try_later");
    } finally {
      await probe.run("answerWith", "none");
      await probe.run("releaseClock");
    }
    const reads = pluggyFakeRequests().filter(({ method }) => method === "GET");
    expect(reads.map(({ path, headers }) => [path, headers["x-api-key"]])).toEqual([
      [`/items/${ana.itemId}`, ana.apiKey],
      [`/items/${bia.itemId}`, bia.apiKey],
    ]);
  });
});

describe("readItem", () => {
  test("readItem sends GET /items/{id} with the key of the session", async () => {
    const person = newPerson();
    await startCall("read_item", probe, person, goodAnswer("read_item", person));

    const urls = (await probe.run("sent")).map(({ url }) => url);
    expect(urls.at(-1)).toBe(`https://api.pluggy.ai/items/${person.itemId}`);
    const requests = pluggyFakeRequests();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: "GET", path: `/items/${person.itemId}`, body: null });
    expect(requests[0]?.headers["x-api-key"]).toBe(person.apiKey);
  });

  test("an item id with a slash and a question mark stays one path segment", async () => {
    const person = newPerson();
    const session = await openSession(probe, person);
    setPluggyFake({ clients: stateOf(person) });
    await probe.resultOf(await probe.run("readItem", session, "a/../auth?x=1"));

    expect(pluggyFakeRequests().map(({ method, path }) => [method, path])).toEqual([
      ["GET", "/items/a%2F..%2Fauth%3Fx%3D1"],
    ]);
  });

  // The URL parser folds these three, encoded or not. The plan leaves the format of the id to PluggyConnection.
  test.each(["..", ".", ""])("item id %j still goes to Pluggy only and is item_unknown", async (itemId) => {
    const person = newPerson();
    const session = await openSession(probe, person);
    await probe.run("sent");

    expect(await probe.resultOf(await probe.run("readItem", session, itemId))).toEqual(personMustAct("item_unknown"));
    const urls = (await probe.run("sent")).map(({ url }) => new URL(url).origin);
    expect(urls).toEqual(["https://api.pluggy.ai"]);
  });

  test.each<[string, PluggyFakeAnswer]>([
    ["404 ITEM_NOT_FOUND", refusal(404, "ITEM_NOT_FOUND")],
    ["400 INVALID_PARAMETERS", refusal(400, "INVALID_PARAMETERS")],
    ["403 SOMETHING_NEW", refusal(403, "SOMETHING_NEW")],
    ["410 SOMETHING_NEW", refusal(410, "SOMETHING_NEW")],
    ["499 without JSON", { status: 499, body: HTML }],
    ["404 without JSON", { status: 404, body: HTML }],
  ])("readItem %s is item_unknown", async (_, answer) => {
    expect(await readAnswer(answer)).toEqual(personMustAct("item_unknown"));
  });

  test.each<[string, PluggyFakeAnswer]>([
    ["401", { status: 401, body: { code: 401, message: "Refused" } }],
    ["403 CLIENT_IP_NOT_ALLOWED", refusal(403, "CLIENT_IP_NOT_ALLOWED")],
    ["404 CLIENT_IP_NOT_ALLOWED", refusal(404, "CLIENT_IP_NOT_ALLOWED")],
    ["204", { status: 204 }],
    ["302", { status: 302, headers: { Location: "https://example.com/" } }],
  ])("readItem %s is no_answer", async (_, answer) => {
    expect(await readAnswer(answer)).toEqual(NO_ANSWER);
    expect(pluggyFakeRequests()).toHaveLength(1);
  });
});

describe("an item becomes an outcome", () => {
  test.each([
    ["executionStatus", { executionStatus: "USER_AUTHORIZATION_EXPIRED" }],
    ["error.code", { executionStatus: "ERROR", error: { code: "USER_AUTHORIZATION_EXPIRED" } }],
  ])("LOGIN_ERROR with %s USER_AUTHORIZATION_EXPIRED is authorization_expired", async (_, fields) => {
    expect(await readItem({ status: "LOGIN_ERROR", ...fields })).toEqual(personMustAct("authorization_expired"));
  });

  test("UPDATED with a consent that ended one second ago is authorization_expired", async () => {
    const consentExpiresAt = new Date(Date.now() - 1000).toISOString();
    expect(await readItem({ status: "UPDATED", executionStatus: "SUCCESS", consentExpiresAt })).toEqual(
      personMustAct("authorization_expired", consentExpiresAt),
    );
  });

  test("a consent ending at the exact moment of the read is healthy and one millisecond earlier is not", async () => {
    const now = Date.now();
    const [atTheRead, justBefore] = [new Date(now).toISOString(), new Date(now - 1).toISOString()];
    await probe.run("freezeClock", now);
    try {
      expect(await readItem({ status: "UPDATED", executionStatus: "SUCCESS", consentExpiresAt: atTheRead })).toEqual({
        outcome: "healthy",
        consentExpiresAt: atTheRead,
      });
      expect(await readItem({ status: "UPDATED", executionStatus: "SUCCESS", consentExpiresAt: justBefore })).toEqual(
        personMustAct("authorization_expired", justBefore),
      );
    } finally {
      await probe.run("releaseClock");
    }
  });

  test("UPDATED with a consent ending in 9999 is healthy", async () => {
    const consentExpiresAt = "9999-12-31T00:00:00.000Z";
    expect(await readItem({ status: "UPDATED", executionStatus: "SUCCESS", consentExpiresAt })).toEqual({
      outcome: "healthy",
      consentExpiresAt,
    });
  });

  test("OUTDATED with USER_AUTHORIZATION_EXPIRED and no passed date is try_later", async () => {
    for (const consentExpiresAt of [null, FUTURE]) {
      expect(
        await readItem({ status: "OUTDATED", executionStatus: "USER_AUTHORIZATION_EXPIRED", consentExpiresAt }),
      ).toEqual({ outcome: "try_later", consentExpiresAt });
    }
  });

  test.each([
    ["LOGIN_ERROR with", { status: "LOGIN_ERROR", executionStatus: "USER_AUTHORIZATION_REVOKED" }],
    [
      "OUTDATED with error.code",
      { status: "OUTDATED", executionStatus: "ERROR", error: { code: "USER_AUTHORIZATION_REVOKED" } },
    ],
    ["UPDATED with error.code", { status: "UPDATED", error: { code: "USER_AUTHORIZATION_REVOKED" } }],
    ["UPDATING with", { status: "UPDATING", executionStatus: "USER_AUTHORIZATION_REVOKED" }],
    ["SOMETHING_NEW with", { status: "SOMETHING_NEW", executionStatus: "USER_AUTHORIZATION_REVOKED" }],
  ])("%s USER_AUTHORIZATION_REVOKED is authorization_revoked", async (_, item) => {
    expect(await readItem(item)).toEqual(personMustAct("authorization_revoked"));
  });

  test.each(["UPDATING", "OUTDATED", "WAITING_USER_INPUT", "SOMETHING_NEW"])(
    "%s past its consent is authorization_expired",
    async (status) => {
      expect(await readItem({ status, consentExpiresAt: PAST })).toEqual(personMustAct("authorization_expired", PAST));
    },
  );

  test.each(["USER_AUTHORIZATION_PENDING", "ACCOUNT_NEEDS_ACTION"])(
    "%s asks for the person only under OUTDATED",
    async (executionStatus) => {
      expect(await readItem({ status: "UPDATING", executionStatus })).toHaveProperty("outcome", "try_later");
      expect(await readItem({ status: "UPDATED", executionStatus })).toHaveProperty("outcome", "healthy");
    },
  );

  test("revoked and already past its consent is authorization_expired", async () => {
    expect(
      await readItem({
        status: "LOGIN_ERROR",
        executionStatus: "USER_AUTHORIZATION_REVOKED",
        consentExpiresAt: PAST,
      }),
    ).toEqual(personMustAct("authorization_expired", PAST));
  });

  test.each([
    ["LOGIN_ERROR with INVALID_CREDENTIALS", { status: "LOGIN_ERROR", executionStatus: "INVALID_CREDENTIALS" }],
    [
      "LOGIN_ERROR with USER_AUTHORIZATION_NOT_GRANTED",
      { status: "LOGIN_ERROR", executionStatus: "USER_AUTHORIZATION_NOT_GRANTED" },
    ],
    ["WAITING_USER_INPUT", { status: "WAITING_USER_INPUT", executionStatus: "WAITING_USER_INPUT" }],
    ["WAITING_USER_ACTION", { status: "WAITING_USER_ACTION", executionStatus: "WAITING_USER_ACTION" }],
    ...["USER_AUTHORIZATION_PENDING", "ACCOUNT_NEEDS_ACTION"].flatMap((code): [string, object][] => [
      [`OUTDATED with executionStatus ${code}`, { status: "OUTDATED", executionStatus: code }],
      [`OUTDATED with error.code ${code}`, { status: "OUTDATED", executionStatus: "ERROR", error: { code } }],
    ]),
  ] as [string, object][])("%s is bank_needs_person", async (_, item) => {
    expect(await readItem(item)).toEqual(personMustAct("bank_needs_person"));
  });

  test.each([
    ["UPDATING", "LOGIN_IN_PROGRESS"],
    ["OUTDATED", "SITE_NOT_AVAILABLE"],
  ])("%s with %s is try_later", async (status, executionStatus) => {
    expect(await readItem({ status, executionStatus })).toEqual({ outcome: "try_later", consentExpiresAt: null });
  });

  test("an item read in full, SUCCESS, is healthy", async () => {
    expect(await readItem({ status: "UPDATED", executionStatus: "SUCCESS", error: null })).toEqual({
      outcome: "healthy",
      consentExpiresAt: null,
    });
  });

  test("UPDATED with PARTIAL_SUCCESS is healthy", async () => {
    expect(await readItem({ status: "UPDATED", executionStatus: "PARTIAL_SUCCESS" })).toEqual({
      outcome: "healthy",
      consentExpiresAt: null,
    });
  });

  test.each([
    ["with status SOMETHING_NEW", { status: "SOMETHING_NEW", executionStatus: "SOMETHING_ELSE" }],
    ["that is an empty object", {}],
    ["that is HTML", HTML],
    ["with a status that is not a string", { status: 1, consentExpiresAt: PAST }],
  ])("an item %s is no_answer", async (_, body) => {
    expect(await readItem(body)).toEqual(NO_ANSWER);
  });

  test("the unknown status and executionStatus are named in one log line", async () => {
    await probe.output();
    await readItem({ status: "SOMETHING_NEW", executionStatus: "SOMETHING_ELSE" });

    const lines = logLines(await probe.output());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ item_status: "SOMETHING_NEW", execution_status: "SOMETHING_ELSE" });
  });

  test("an unknown status in another spelling is named too", async () => {
    await probe.output();
    await readItem({ status: "merging", executionStatus: "Some thing-new" });

    const lines = logLines(await probe.output());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ item_status: "merging", execution_status: "Some thing-new" });
  });

  test("a client id in the place of an unknown status is not logged", async () => {
    const person = newPerson();
    await startCall("read_item", probe, person, {
      status: 200,
      body: { status: person.clientId, executionStatus: person.clientSecret },
    });

    const output = await probe.output();
    expect(logLines(output)).toHaveLength(1);
    expect(output).not.toContain(person.clientId);
    expect(output).not.toContain(person.clientSecret);
  });

  test("consentExpiresAt past the year 9999 in UTC is still the instant Pluggy sent", async () => {
    const { consentExpiresAt } = await readItem({
      status: "UPDATED",
      consentExpiresAt: "9999-12-31T23:59:59.999-03:00",
    });
    expect(consentExpiresAt).toBe("+010000-01-01T02:59:59.999Z");
  });

  test("consentExpiresAt keeps the instant in 9999", async () => {
    const consentExpiresAt = "9999-12-31T23:59:59.999Z";
    expect(await readItem({ status: "UPDATED", consentExpiresAt })).toEqual({ outcome: "healthy", consentExpiresAt });
  });

  test("consentExpiresAt with an offset comes back in UTC", async () => {
    expect(await readItem({ status: "UPDATED", consentExpiresAt: "2099-01-01T00:00:00-03:00" })).toEqual({
      outcome: "healthy",
      consentExpiresAt: "2099-01-01T03:00:00.000Z",
    });
  });

  test.each<[string, object]>([
    ["null", { consentExpiresAt: null }],
    ["absent", {}],
    ['"soon"', { consentExpiresAt: "soon" }],
    ['"1"', { consentExpiresAt: "1" }],
    ["on February 30", { consentExpiresAt: "2020-02-30T00:00:00.000Z" }],
    ["without a time", { consentExpiresAt: "2020-01-01" }],
    ["without a time zone", { consentExpiresAt: "2020-01-01T00:00:00" }],
    ["as a number", { consentExpiresAt: 1 }],
  ])("consentExpiresAt %s is null and healthy", async (_, fields) => {
    expect(await readItem({ status: "UPDATED", executionStatus: "SUCCESS", ...fields })).toEqual({
      outcome: "healthy",
      consentExpiresAt: null,
    });
  });

  test("every outcome read from an item carries its consentExpiresAt", async () => {
    const results = [];
    for (const [status, executionStatus] of [
      ["UPDATED", "SUCCESS"],
      ["OUTDATED", "SITE_NOT_AVAILABLE"],
      ["LOGIN_ERROR", "USER_AUTHORIZATION_EXPIRED"],
      ["LOGIN_ERROR", "USER_AUTHORIZATION_REVOKED"],
      ["LOGIN_ERROR", "INVALID_CREDENTIALS"],
    ]) {
      results.push(await readItem({ status, executionStatus, consentExpiresAt: FUTURE }));
    }

    expect(results).toEqual([
      { outcome: "healthy", consentExpiresAt: FUTURE },
      { outcome: "try_later", consentExpiresAt: FUTURE },
      personMustAct("authorization_expired", FUTURE),
      personMustAct("authorization_revoked", FUTURE),
      personMustAct("bank_needs_person", FUTURE),
    ]);
  });

  test("fields the gateway does not read change nothing", async () => {
    const known = { connector: { id: 1, name: "Bank" }, lastUpdatedAt: PAST, nextAutoSyncAt: PAST };
    const unseen = {
      id: randomUUID(),
      reason: "SOMETHING_ELSE",
      expiresAt: PAST,
      products: [{ status: "LOGIN_ERROR" }],
    };
    for (const [status, executionStatus, expected] of [
      ["UPDATED", "SUCCESS", { outcome: "healthy", consentExpiresAt: null }],
      ["OUTDATED", "SITE_NOT_AVAILABLE", { outcome: "try_later", consentExpiresAt: null }],
      ["LOGIN_ERROR", "INVALID_CREDENTIALS", personMustAct("bank_needs_person")],
    ] as const) {
      expect(await readItem({ status, executionStatus })).toEqual(expected);
      expect(await readItem({ status, executionStatus, ...known })).toEqual(expected);
      expect(await readItem({ status, executionStatus, ...unseen })).toEqual(expected);
    }
  });
});
