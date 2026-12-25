import { randomUUID } from "node:crypto";
import { pluggyFakeRequests } from "../utils";
import {
  CREDENTIALS_REFUSED,
  DOWN,
  SECRET_EXPIRED,
  SECRET_REFUSED,
  World,
  add,
  connectionOf,
  deleteMyData,
  disconnect,
  itemAnswer,
  jsonOf,
  newCredentials,
  remove,
  save,
} from "./support";
import type { Credentials } from "./support";

const waitFor = (seconds: number) => ({ status: 429, headers: { "Retry-After": String(seconds) }, body: {} });
const WAIT_ONE_SECOND = waitFor(1);
const CHANGED = {
  status: 409,
  body: {
    name: "pluggy_connection_changed",
    message: "Sua conexão mudou enquanto salvávamos. Tente de novo",
    action: "Confira sua conexão e tente de novo",
    status_code: 409,
  },
};

const world = new World();

beforeAll(() => world.open());
afterAll(() => world.close());
beforeEach(() => world.reset());

const keyOf = ({ apiKey }: Credentials) => ({ status: 200, body: { apiKey } });

// Starts the request, runs `meanwhile` once Pluggy has asked it to wait at `path`, and gives the request's answer.
const answerAfter = async (
  request: () => Promise<Response>,
  path: string,
  meanwhile: () => Promise<{ ok: boolean }>,
) => {
  let isAnswered = false;
  const answer = request().finally(() => (isAnswered = true));
  const deadline = Date.now() + 5000;
  while (!pluggyFakeRequests().some((sent) => sent.path === path)) {
    if (Date.now() > deadline) {
      throw new Error(`Pluggy was never asked for ${path}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const { ok } = await meanwhile();
  expect({ ok, isAnswered }).toEqual({ ok: true, isAnswered: false });
  return await jsonOf(await answer);
};

const saveThatWaits = (
  credentials: Credentials,
  then: Parameters<World["pluggyAnswersAuth"]>[1] = keyOf(credentials),
) => {
  world.pluggyAnswersAuth(credentials, [WAIT_ONE_SECOND, ...[then].flat()]);
  return () => save(world.ana, credentials);
};

const addThatWaits = (credentials: Credentials) => {
  const itemId = randomUUID();
  world.pluggyHasItem(credentials, itemId, [WAIT_ONE_SECOND, itemAnswer("WAITING_USER_INPUT")]);
  return { path: `/items/${itemId}`, request: () => add(world.ana, itemId) };
};

describe("a save that waited on Pluggy", () => {
  test("C119 a disconnect beats a save that was waiting", async () => {
    await world.connect(world.ana);
    const request = saveThatWaits(newCredentials());

    expect(await answerAfter(request, "/auth", () => disconnect(world.ana))).toEqual(CHANGED);

    expect((await connectionOf(world.ana)).body.client_id).toBeNull();
  });

  test("C120 delete my data beats a save that was waiting", async () => {
    await world.connect(world.ana);
    const request = saveThatWaits(newCredentials());

    expect(await answerAfter(request, "/auth", () => deleteMyData(world.ana))).toEqual(CHANGED);

    expect(await world.count("pluggy_connections")).toBe(0);
  });

  test("C121 the save that finished first stands", async () => {
    await world.connect(world.ana);
    const second = newCredentials();
    world.pluggyAccepts(second);
    const request = saveThatWaits(newCredentials());

    expect(await answerAfter(request, "/auth", () => save(world.ana, second))).toEqual(CHANGED);

    await world.addBank(world.ana, second);
    expect(JSON.parse(pluggyFakeRequests()[0]?.body ?? "")).toEqual({
      clientId: second.clientId,
      clientSecret: second.clientSecret,
    });
  });

  test("C137 delete my data beats a first save that was waiting", async () => {
    const request = saveThatWaits(newCredentials());

    expect(await answerAfter(request, "/auth", () => deleteMyData(world.ana))).toEqual(CHANGED);

    expect(await world.count("pluggy_connections")).toBe(0);
  });

  test("C138 a disconnect beats a first save that was waiting", async () => {
    const request = saveThatWaits(newCredentials());

    expect(await answerAfter(request, "/auth", () => disconnect(world.ana))).toEqual(CHANGED);

    expect((await connectionOf(world.ana)).body.client_id).toBeNull();
  });

  test("C139 a refused first save leaves no row and touches no other save", async () => {
    for (const [answer, status] of [
      [SECRET_REFUSED, 422],
      [DOWN, 503],
    ] as const) {
      const credentials = newCredentials();
      world.pluggyAnswersAuth(credentials, answer);
      expect((await save(world.ana, credentials)).status).toBe(status);
      expect(await world.count("pluggy_connections")).toBe(0);
    }

    const other = newCredentials();
    world.pluggyAccepts(other);
    let saved: unknown;
    const refused = await answerAfter(saveThatWaits(newCredentials(), SECRET_REFUSED), "/auth", async () => {
      const response = await save(world.ana, other);
      saved = await world.connectionRow(world.ana);
      return response;
    });

    expect(refused).toMatchObject({ status: 422, body: CREDENTIALS_REFUSED });
    expect(saved).toMatchObject({ client_id: other.clientId });
    expect(await world.connectionRow(world.ana)).toEqual(saved);
  });
});

describe("two first saves at once", () => {
  test("C141 a refused save never makes another first save fail", async () => {
    for (const startsFirst of ["accepted", "refused"]) {
      await world.reset();
      const [accepted, refused] = [newCredentials(), newCredentials()];
      world.pluggyAnswersAuth(accepted, [waitFor(2), keyOf(accepted)]);
      const refusedSave = async () => ({ ok: (await save(world.ana, refused)).status === 422 });
      let meanwhile = refusedSave;
      if (startsFirst === "refused") {
        world.pluggyAnswersAuth(refused, [WAIT_ONE_SECOND, SECRET_REFUSED]);
        const started = refusedSave();
        while (pluggyFakeRequests().length === 0) {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        meanwhile = () => started;
      }

      const { status } = await answerAfter(() => save(world.ana, accepted), "/auth", meanwhile);

      expect({ startsFirst, status }).toEqual({ startsFirst, status: 200 });
      expect((await connectionOf(world.ana)).body.client_id).toBe(accepted.clientId);
    }
  });
});

describe("an add that waited on Pluggy", () => {
  test("C140 a removal beats an add of the same bank that was waiting", async () => {
    const credentials = await world.connect(world.ana);
    const { itemId, id } = await world.addBank(world.ana, credentials);
    world.pluggyHasItem(credentials, itemId, [WAIT_ONE_SECOND, itemAnswer("UPDATED")]);

    const answer = await answerAfter(
      () => add(world.ana, itemId),
      `/items/${itemId}`,
      () => remove(world.ana, id),
    );

    expect(answer).toEqual(CHANGED);
    expect((await connectionOf(world.ana)).body.items).toEqual([]);
  });

  test("removing another bank does not stop an add that was waiting", async () => {
    const credentials = await world.connect(world.ana);
    const { id } = await world.addBank(world.ana, credentials);
    const { path, request } = addThatWaits(credentials);

    expect((await answerAfter(request, path, () => remove(world.ana, id))).status).toBe(201);
  });

  test("C122 delete my data beats an add that was waiting", async () => {
    const { path, request } = addThatWaits(await world.connect(world.ana));

    expect(await answerAfter(request, path, () => deleteMyData(world.ana))).toEqual(CHANGED);

    for (const table of ["pluggy_connections", "pluggy_items", "pluggy_item_accounts", "notifications"]) {
      expect({ table, rows: await world.count(table) }).toEqual({ table, rows: 0 });
    }
  });

  test("C123 a disconnect beats an expired secret that arrives late", async () => {
    const credentials = await world.connect(world.ana);
    world.pluggyAnswersAuth(credentials, [WAIT_ONE_SECOND, SECRET_EXPIRED]);

    const answer = await answerAfter(
      () => add(world.ana, randomUUID()),
      "/auth",
      () => disconnect(world.ana),
    );

    expect(answer).toEqual(CHANGED);
    expect((await world.connectionRow(world.ana)).attention_reason).toBeNull();
    expect(await world.count("notifications")).toBe(0);
  });

  test("C124 an add that began before a save writes nothing", async () => {
    const credentials = await world.connect(world.ana);
    const { path, request } = addThatWaits(credentials);

    expect(await answerAfter(request, path, () => save(world.ana, credentials))).toEqual(CHANGED);

    expect(await world.count("pluggy_items")).toBe(0);
    expect(await world.count("notifications")).toBe(0);
  });
});
