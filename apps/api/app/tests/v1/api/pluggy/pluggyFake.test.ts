import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pluggyFakeRequests, setPluggyFake } from "../utils";
import {
  API_ROOT,
  Probe,
  credentialsOf,
  keyAnswer,
  newKey,
  newPerson,
  newSecret,
  openSession,
  stateOf,
} from "./probeClient";
import type { Person } from "./probeClient";

const PLUGGY = "https://api.pluggy.ai";
const REPO_ROOT = join(API_ROOT, "..", "..");
const FAKE = "app/tests/fakes/pluggyApi.mjs";

let probe: Probe;

beforeAll(async () => {
  probe = await Probe.open();
});

afterAll(async () => {
  await probe.close();
});

const postAuth = async (credentials: object, from = probe) => {
  const { status, body } = await from.run("fetch", `${PLUGGY}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  return { status, body: JSON.parse(body) as Record<string, unknown> };
};

const getItem = async (idAndQuery: string, key?: unknown) => {
  const headers: Record<string, string> = key === undefined ? {} : { "X-API-KEY": String(key) };
  const { status, body } = await probe.run("fetch", `${PLUGGY}/items/${idAndQuery}`, { headers });
  return { status, body: JSON.parse(body) as Record<string, unknown> };
};

const itemOf = (person: Person) => ({ status: 200, body: { id: person.itemId, status: "UPDATED" } });

describe("the fake answers as Pluggy does", () => {
  const [ana, bia] = [newPerson(), newPerson()];
  let key: unknown;

  beforeEach(async () => {
    setPluggyFake({
      clients: {
        [ana.clientId]: { secret: ana.clientSecret, items: { [ana.itemId]: itemOf(ana) } },
        ...stateOf(bia, { item: itemOf(bia) }),
      },
    });
    key = (await postAuth(credentialsOf(ana))).body.apiKey;
  });

  test("the fake issues a key and serves the item of its client", async () => {
    expect(typeof key).toBe("string");
    expect(key).not.toBe("");
    expect(await getItem(ana.itemId, key)).toEqual(itemOf(ana));
  });

  test("the fake refuses a wrong secret with 401 CLIENT_KEYS_UNAUTHORIZED", async () => {
    const answer = await postAuth({ clientId: ana.clientId, clientSecret: newSecret() });
    expect(answer).toMatchObject({ status: 401, body: { code: 401, codeDescription: "CLIENT_KEYS_UNAUTHORIZED" } });
  });

  test("the fake refuses an unknown client id with 401 CLIENT_KEYS_UNAUTHORIZED", async () => {
    const answer = await postAuth({ clientId: randomUUID(), clientSecret: ana.clientSecret });
    expect(answer).toMatchObject({ status: 401, body: { codeDescription: "CLIENT_KEYS_UNAUTHORIZED" } });
  });

  test("the fake hides the item of another client with 404 ITEM_NOT_FOUND", async () => {
    expect(await getItem(bia.itemId, key)).toMatchObject({ status: 404, body: { codeDescription: "ITEM_NOT_FOUND" } });
  });

  test("the fake answers an item nobody has with 404 ITEM_NOT_FOUND", async () => {
    expect(await getItem(randomUUID(), key)).toMatchObject({
      status: 404,
      body: { codeDescription: "ITEM_NOT_FOUND" },
    });
  });

  test("the fake refuses an item id that is not a UUID with 400 INVALID_PARAMETERS", async () => {
    expect(await getItem("not-a-uuid", key)).toMatchObject({
      status: 400,
      body: { codeDescription: "INVALID_PARAMETERS" },
    });
  });

  test("the fake refuses a GET without a key with 401", async () => {
    expect(await getItem(ana.itemId)).toHaveProperty("status", 401);
  });

  test("the fake refuses a key it did not issue with 401", async () => {
    expect(await getItem(ana.itemId, newKey())).toHaveProperty("status", 401);
  });

  test("the fake refuses a query string with 400 INVALID_PARAMETERS", async () => {
    expect(await getItem(`${ana.itemId}?page=1`, key)).toMatchObject({
      status: 400,
      body: { codeDescription: "INVALID_PARAMETERS" },
    });
  });

  test("the fake without a state file refuses every client", async () => {
    const emptyTmp = mkdtempSync(join(tmpdir(), "buzzy-pluggy-no-state-"));
    const stateless = await Probe.open({ TMPDIR: emptyTmp });
    try {
      for (const person of [ana, bia, newPerson()]) {
        expect(await postAuth(credentialsOf(person), stateless)).toMatchObject({
          status: 401,
          body: { codeDescription: "CLIENT_KEYS_UNAUTHORIZED" },
        });
      }
    } finally {
      await stateless.close();
      rmSync(emptyTmp, { recursive: true });
    }
  });
});

describe("the fake stands between the suite and the network", () => {
  test("nothing sent to Pluggy reaches the network", async () => {
    setPluggyFake({ clients: {} });
    for (const [method, path, refused] of [
      ["GET", "/accounts", 401],
      ["PATCH", `/items/${randomUUID()}`, 404],
      ["PUT", `/items/${randomUUID()}`, 404],
      ["DELETE", `/items/${randomUUID()}`, 404],
    ] as const) {
      const answers = await probe.run("fetchInEveryForm", `${PLUGGY}${path}`, { method });
      expect(answers.map(({ status }) => status)).toEqual([refused, refused, refused]);
    }
    await postAuth({});
    await getItem(randomUUID());

    expect(pluggyFakeRequests()).toHaveLength(14);
    expect(await probe.run("networkCalls")).toBe(0);
  });

  test("a request to any other address passes the fake untouched", async () => {
    setPluggyFake({ clients: {} });
    const other = await probe.run("passesUntouched", "https://api.pluggy.ai.example.com/items/1?x=1", {
      method: "POST",
      headers: { "X-Test": "1" },
      body: "text",
    });
    expect(other).toEqual({ response: { status: 299, body: "from the network" }, untouched: true });

    const google = await probe.run("fetch", "https://oauth2.googleapis.com/token", {
      method: "POST",
      body: "code=bad",
    });
    expect(google.status).toBe(400);
    expect(JSON.parse(google.body)).toHaveProperty("error", "invalid_grant");
    expect(pluggyFakeRequests()).toEqual([]);
  });
});

describe("a test steers the fake", () => {
  const outcomeOf = async (call: number) => (await probe.resultOf(call)).outcome;

  test("a new state answers the next request without a restart", async () => {
    const person = newPerson();
    const session = await openSession(probe, person);
    setPluggyFake({ clients: stateOf(person, { item: { status: 200, body: { status: "UPDATED" } } }) });
    expect(await outcomeOf(await probe.run("readItem", session, person.itemId))).toBe("healthy");

    setPluggyFake({ clients: stateOf(person, { item: { status: 200, body: { status: "OUTDATED" } } }) });
    expect(await outcomeOf(await probe.run("readItem", session, person.itemId))).toBe("try_later");
  });

  test("a list is served in order, repeats its last answer and starts again", async () => {
    const person = newPerson();
    const busy = { status: 429, headers: { "Retry-After": "0" }, body: {} };
    const state = { clients: stateOf(person, { item: [busy, itemOf(person)] }) };
    await openSession(probe, person);
    for (let round = 0; round < 2; round += 1) {
      setPluggyFake(state);
      const statuses = [];
      for (let request = 0; request < 3; request += 1) {
        statuses.push((await getItem(person.itemId, person.apiKey)).status);
      }
      expect(statuses).toEqual([429, 200, 200]);
    }
  });

  test("the fake lists what it received since the last state", async () => {
    const person = newPerson();
    const session = await openSession(probe, person);
    expect(pluggyFakeRequests()).toHaveLength(1);
    setPluggyFake({ clients: stateOf(person, { auth: keyAnswer(person), item: { fault: "hang" } }) });
    expect(pluggyFakeRequests()).toEqual([]);

    await postAuth(credentialsOf(person));
    await getItem("not-a-uuid?page=1", person.apiKey);
    await probe.run("freezeClock", Date.now());
    try {
      await probe.run("readItem", session, person.itemId);
      await probe.run("tick", 30_000);
    } finally {
      await probe.run("releaseClock");
    }

    expect(pluggyFakeRequests()).toEqual([
      {
        method: "POST",
        path: "/auth",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(credentialsOf(person)),
        aborted: false,
      },
      {
        method: "GET",
        path: "/items/not-a-uuid?page=1",
        headers: { "x-api-key": person.apiKey },
        body: null,
        aborted: false,
      },
      {
        method: "GET",
        path: `/items/${person.itemId}`,
        headers: { "x-api-key": person.apiKey },
        body: null,
        aborted: true,
      },
    ]);
  });
});

describe("the fake and the credentials stay where they belong", () => {
  const read = (...path: string[]) => readFileSync(join(...path), "utf8");
  const filesUnder = (folder: string) =>
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));

  const scriptsOf = () => (JSON.parse(read(API_ROOT, "package.json")) as { scripts: Record<string, string> }).scripts;
  const dockerfile = () => read(API_ROOT, "Dockerfile");
  const compose = () => read(REPO_ROOT, "infra", "prod", "compose.yaml");

  const expectOnlyTestAndWatch = (scripts: Record<string, string>) => {
    const loading = Object.entries(scripts).filter(([, command]) => command.includes("pluggyApi"));
    expect(loading.map(([name]) => name).sort()).toEqual(["test", "watch"]);
    for (const [, command] of loading) {
      expect(command).toContain(`--import ./app/tests/fakes/googleTokenEndpoint.mjs --import ./${FAKE} `);
    }
  };
  const expectNoFake = (file: string) => {
    expect(file).not.toContain("pluggyApi");
    expect(file).not.toContain("app/tests/fakes");
  };

  test("only the test and watch scripts load the Pluggy fake", () => {
    expectOnlyTestAndWatch(scriptsOf());
  });

  test("the production image and stack never name the Pluggy fake", () => {
    expectNoFake(dockerfile());
    expectNoFake(compose());
  });

  test("the rule fails when dev, start or the Dockerfile names the fake", () => {
    for (const name of ["dev", "start"]) {
      const scripts = scriptsOf();
      expect(scripts).toHaveProperty(name);
      expect(() => expectOnlyTestAndWatch({ ...scripts, [name]: `${scripts[name]} --import ./${FAKE}` })).toThrow();
    }
    expect(() => expectNoFake(`${dockerfile()}\nCOPY apps/api/${FAKE} ./`)).toThrow();
    expect(() => expectNoFake(`${dockerfile()}\nCMD ["node", "--import", "./${FAKE}"]`)).toThrow();
  });

  test("no credential or item id is written in the tests", () => {
    const written = /pluggy_sk_[A-Za-z0-9]{16,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    expect(newSecret()).toMatch(written);
    expect(randomUUID()).toMatch(written);

    const files = filesUnder(join(API_ROOT, "app", "tests"));
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((file) => written.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  test("one module only knows the address of Pluggy", () => {
    const naming = filesUnder(join(API_ROOT, "app"))
      .map((file) => relative(API_ROOT, file))
      .filter((file) => !file.startsWith(join("app", "tests")) && read(API_ROOT, file).includes("api.pluggy.ai"));

    expect(naming).toEqual([join("app", "infra", "pluggy", "consts.ts")]);
  });
});
