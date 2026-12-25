import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { encryptSecret } from "infra/custody/secretCustody";
import { API_ROOT, newKey } from "../pluggy/probeClient";
import { callApi, pluggyFakeRequests } from "../utils";
import { ApiProcess } from "./apiProcess";
import {
  DOWN,
  SECRET_EXPIRED,
  SECRET_REFUSED,
  World,
  brokenAfterTheSecret,
  expectNoPieceOf,
  newCredentials,
  onlyTheRandomPart,
  save,
} from "./support";

const STORED_SECRET = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const world = new World();
let tracing: ApiProcess;

beforeAll(async () => {
  await world.open();
  tracing = await ApiProcess.start({ LOG_LEVEL: "trace" });
});
afterAll(async () => {
  await tracing.stop();
  await world.close();
});
beforeEach(() => world.reset());

const partsOf = (stored: string) =>
  stored
    .split(".")
    .slice(1)
    .map((part) => Buffer.from(part, "base64url"));

test("C3 the stored secret is v1 iv tag ciphertext and never the same twice", async () => {
  const credentials = newCredentials();
  world.pluggyAccepts(credentials);
  const stored: string[] = [];
  for (let round = 0; round < 2; round += 1) {
    expect((await save(world.ana, credentials)).status).toBe(200);
    stored.push((await world.connectionRow(world.ana)).client_secret);
  }

  for (const value of stored) {
    expect(value).toMatch(STORED_SECRET);
    const [iv, tag, ciphertext] = partsOf(value);
    expect([iv?.length, tag?.length]).toEqual([12, 16]);
    for (const text of [value, ...[iv, tag, ciphertext].map((part) => String(part?.toString("latin1")))]) {
      expect(text).not.toContain(credentials.clientSecret);
      expectNoPieceOf(credentials.clientSecret, text);
    }
  }
  const [first, second] = stored.map((value) => value.split("."));
  expect(second).not.toEqual(first);
  expect(second?.[1]).not.toBe(first?.[1]);
});

describe("who decrypts", () => {
  type Source = { file: string; text: string };

  const sources = (): Source[] =>
    readdirSync(join(API_ROOT, "app"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => ({ file: relative(join(API_ROOT, "app"), path), text: readFileSync(path, "utf8") }))
      .filter(({ file }) => !file.startsWith("tests"));

  const expectOneReader = (files: Source[]) => {
    const custody = join("infra", "custody", "secretCustody.ts");
    expect(files.find(({ file }) => file === custody)?.text).toContain("export const decryptSecret =");
    const readers = files.filter(({ file, text }) => file !== custody && text.includes("decryptSecret"));
    expect(readers).toHaveLength(1);
    expect(readers[0]?.text).toContain("const authenticateConnection =");
  };

  test("C28 one file only decrypts and the rule fails on a second", () => {
    expectOneReader(sources());

    const second = { file: "api/v1/other.ts", text: 'import { decryptSecret } from "infra/custody/secretCustody";' };
    expect(() => expectOneReader([...sources(), second])).toThrow();
  });
});

describe("authenticateConnection", () => {
  type Answer = { result: Record<string, unknown>; item?: { outcome: string } };

  const authenticate = async (userIds: string[], itemId = ""): Promise<Answer[]> => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        ...["tsx", "./app/tests/fakes/pluggyApi.mjs"].flatMap((preload) => ["--import", preload]),
        "app/tests/v1/api/pluggyConnection/connectionProbe.ts",
        itemId,
        ...userIds,
      ],
      { cwd: API_ROOT, env: { ...process.env, LOG_LEVEL: "silent" } },
    );
    return JSON.parse(stdout) as Answer[];
  };

  const personWithRow = async (name: string, answer?: Parameters<World["pluggyAnswersAuth"]>[1]) => {
    const { rows } = await world.client.query("INSERT INTO users (username, email) VALUES ($1, $2) RETURNING id", [
      name,
      `${name}@test.com`,
    ]);
    const id: string = rows[0].id;
    const credentials = newCredentials();
    if (answer) {
      world.pluggyAnswersAuth(credentials, answer);
    }
    await world.client.query(
      "INSERT INTO pluggy_connections (user_id, client_id, client_secret, revision) VALUES ($1, $2, $3, 1)",
      [id, credentials.clientId, encryptSecret(credentials.clientSecret, id)],
    );
    return { id, credentials };
  };

  test("C35 authenticateConnection answers what the gateway answers", async () => {
    const healthy = await personWithRow("healthy", { status: 200, body: { apiKey: newKey() } });
    const expired = await personWithRow("expired", SECRET_EXPIRED);
    const refused = await personWithRow("refused", SECRET_REFUSED);
    const silent = await personWithRow("silent", DOWN);
    const itemId = randomUUID();
    world.pluggyHasItem(healthy.credentials, itemId, "UPDATED");

    const answers = await authenticate([healthy.id, expired.id, refused.id, silent.id], itemId);

    expect(answers).toEqual([
      { result: { outcome: "healthy", session: {} }, item: { outcome: "healthy", consentExpiresAt: null } },
      { result: { outcome: "person_must_act", reason: "secret_expired" } },
      { result: { outcome: "person_must_act", reason: "secret_refused" } },
      { result: { outcome: "no_answer" } },
    ]);
    const { rows } = await world.client.query("SELECT DISTINCT attention_reason FROM pluggy_connections");
    expect(rows).toEqual([{ attention_reason: null }]);
  });

  test("C36 authenticateConnection tells not_connected from a secret it cannot read", async () => {
    const altered = await personWithRow("altered", { status: 200, body: { apiKey: newKey() } });
    await world.client.query(
      "UPDATE pluggy_connections SET client_secret = 'v2' || substr(client_secret, 3) WHERE user_id = $1",
      [altered.id],
    );
    const gone = await personWithRow("gone");
    await world.client.query(
      "UPDATE pluggy_connections SET client_id = NULL, client_secret = NULL, revision = 2 WHERE user_id = $1",
      [gone.id],
    );

    expect(await authenticate([world.ana.id, gone.id, altered.id])).toEqual([
      { result: { outcome: "not_connected" } },
      { result: { outcome: "not_connected" } },
      { result: { outcome: "no_answer" } },
    ]);
    expect(pluggyFakeRequests()).toEqual([]);
  });
});

test("C125 a body that is not JSON is a 400 and no piece of it comes back or is printed", async () => {
  const credentials = newCredentials();
  const { cookie } = world.ana;
  for (const body of [brokenAfterTheSecret(credentials), onlyTheRandomPart(credentials)]) {
    for (const origin of [tracing.origin, process.env.BASE_URL]) {
      const response = await callApi("PUT", "/pluggy-connection", { cookie, body, origin });
      expect(response.status).toBe(400);
      expectNoPieceOf(credentials.clientSecret, await response.text());
    }
  }

  const output = await tracing.outputSoFar();
  expect(output).toContain("/api/v1/pluggy-connection");
  expectNoPieceOf(credentials.clientSecret, output);
  expect(pluggyFakeRequests()).toEqual([]);
});
