import { callApi, pluggyFakeRequests } from "../utils";
import {
  CREDENTIALS_REFUSED,
  DOWN,
  SECRET_EXPIRED,
  SECRET_REFUSED,
  UNREACHABLE,
  World,
  connectionOf,
  jsonOf,
  newCredentials,
  save,
} from "./support";

const NOTHING_SAVED = { client_id: null, attention_reason: null, items: [] };

const world = new World();

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(() => world.reset());

const putBody = async (cookie: string, body: unknown) =>
  await jsonOf(await callApi("PUT", "/pluggy-connection", { cookie, body }));

describe("PUT /api/v1/pluggy-connection", () => {
  test("C1 a first save answers 200 with what GET gives", async () => {
    const credentials = newCredentials();
    world.pluggyAccepts(credentials);

    const saved = await jsonOf(await save(world.ana, credentials));

    expect(saved).toEqual({
      status: 200,
      body: { client_id: credentials.clientId, attention_reason: null, items: [] },
    });
    expect(await connectionOf(world.ana)).toEqual(saved);
  });

  test("C6 an invalid body names its fields and saves nothing", async () => {
    const { clientId: client_id, clientSecret: client_secret } = newCredentials();
    for (const [body, fields] of [
      [{ client_id: "abc", client_secret }, ["client_id"]],
      [{ client_id, client_secret: "" }, ["client_secret"]],
      [{ client_id, client_secret: " \n " }, ["client_secret"]],
      [{ client_id, client_secret: 42 }, ["client_secret"]],
      [{ client_id, client_secret: "x".repeat(513) }, ["client_secret"]],
      [{ client_id: "abc", client_secret: "" }, ["client_id", "client_secret"]],
      [undefined, ["client_id", "client_secret"]],
    ] as [unknown, string[]][]) {
      const answer = await putBody(world.ana.cookie, body);

      expect(answer).toMatchObject({ status: 422, body: { name: "validation_error", status_code: 422 } });
      expect(String(answer.body.message).match(/client_\w+/g)).toEqual(fields);
      expect(answer.body.message).not.toContain("These fields are not valid");
    }
    expect(pluggyFakeRequests()).toEqual([]);
    expect(await world.count("pluggy_connections")).toBe(0);
  });

  test("C7 a secret of 512 characters after trimming is accepted", async () => {
    for (const around of ["", " "]) {
      const credentials = { ...newCredentials(), clientSecret: "x".repeat(512) };
      world.pluggyAccepts(credentials);

      const response = await save(world.ana, {
        ...credentials,
        clientSecret: `${around}${credentials.clientSecret}${around}`,
      });

      expect(response.status).toBe(200);
    }
  });

  test("C8 a pair Pluggy refuses is a 422 and is not stored", async () => {
    for (const refused of [SECRET_REFUSED, SECRET_EXPIRED]) {
      const credentials = newCredentials();
      world.pluggyAnswersAuth(credentials, refused);

      const answer = await jsonOf(await save(world.ana, credentials));

      expect(answer).toMatchObject({ status: 422, body: CREDENTIALS_REFUSED });
      expect(await world.count("pluggy_connections")).toBe(0);
    }
  });

  test("C10 a save Pluggy does not answer is a 503 and stores nothing", async () => {
    const credentials = newCredentials();
    world.pluggyAnswersAuth(credentials, DOWN);

    expect(await jsonOf(await save(world.ana, credentials))).toMatchObject({ status: 503, body: UNREACHABLE });
    expect(await world.count("pluggy_connections")).toBe(0);

    await world.connect(world.ana);
    const before = await world.connectionRow(world.ana);
    expect((await save(world.ana, credentials)).status).toBe(503);
    expect(await world.connectionRow(world.ana)).toEqual(before);
  });

  test("C11 without the permission a save is 403 before the body is read", async () => {
    const credentials = newCredentials();
    world.pluggyAccepts(credentials);

    const valid = await jsonOf(await save(world.carla, credentials));
    const invalid = await putBody(world.carla.cookie, { client_id: "abc" });

    for (const answer of [valid, invalid]) {
      expect(answer).toMatchObject({ status: 403, body: { name: "forbidden", status_code: 403 } });
    }
    expect(pluggyFakeRequests()).toEqual([]);
    expect(await world.count("pluggy_connections")).toBe(0);
  });

  test("C12 a permission taken away reaches a living session", async () => {
    const credentials = await world.connect(world.ana);
    await world.setPermissions(world.ana, ["create:session:own"]);

    expect((await save(world.ana, credentials)).status).toBe(403);
  });

  test("C13 a save over a connection replaces the pair and clears its reason", async () => {
    await world.connect(world.ana);
    for (const reason of ["secret_expired", "secret_refused"]) {
      await world.updateConnection(world.ana, "attention_reason", reason);
      await world.updateConnection(world.ana, "failing_since", "2026-01-02");
      await world.updateConnection(world.ana, "secret_saved_at", "2026-01-02T00:00:00Z");
      const before = await world.connectionRow(world.ana);
      const startedAt = Date.now();

      const credentials = await world.connect(world.ana);

      const after = await world.connectionRow(world.ana);
      expect(after).toMatchObject({
        id: before.id,
        client_id: credentials.clientId,
        attention_reason: null,
        failing_since: null,
      });
      expect(after.client_secret).not.toBe(before.client_secret);
      expect(Math.abs(after.secret_saved_at.getTime() - startedAt)).toBeLessThan(5000);
    }
  });
});

describe("GET /api/v1/pluggy-connection", () => {
  test("C30 GET before anything was saved is 200 and empty", async () => {
    for (const person of [world.ana, world.carla]) {
      expect(await connectionOf(person)).toEqual({ status: 200, body: NOTHING_SAVED });
    }
    expect(pluggyFakeRequests()).toEqual([]);
  });
});
