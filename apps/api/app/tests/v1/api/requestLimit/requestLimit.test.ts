import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { clientAddress, createRequestCounter } from "api/requestLimit/helpers";
import { GOOGLE_CALLBACK_PATH } from "api/v1/session/consts";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import { NOT_FOUND_BODY, UNAUTHORIZED_BODY, applyMigrations, cleanDatabase, registerAndActivate } from "../utils";

const LIMIT = 120;
const PARALLEL_REQUESTS = 20;
const PERSON = { username: "limited", email: "limited@test.com", password: "SecurePass!123" };
const TOO_MANY_REQUESTS_BODY = {
  name: "too_many_requests_error",
  message: "Too many requests.",
  action: "Wait a moment and try again.",
  status_code: 429,
};

let client: Client;

// From the documentation range 2001:db8::/32, new on every run: a rerun against the same server starts from zero.
const newAddress = () => `2001:db8::${randomBytes(2).toString("hex")}:${randomBytes(2).toString("hex")}`;

const send = async (path: string, forwardedFor?: string, init: RequestInit = {}) =>
  await fetch(`${process.env.BASE_URL}${path}`, {
    redirect: "manual",
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(forwardedFor === undefined ? {} : { "X-Forwarded-For": forwardedFor }),
    },
  });

const getStatus = (forwardedFor?: string) => send("/api/v1/status", forwardedFor);
const getUnknownPath = (forwardedFor?: string) => send("/api/v1/nothing-here", forwardedFor);
const postInvitation = (forwardedFor?: string) =>
  send("/api/v1/invitations", forwardedFor, { method: "POST", body: JSON.stringify({ email: "ana@test.com" }) });
const login = (forwardedFor: string, password: string) =>
  send("/api/v1/session/login", forwardedFor, {
    method: "POST",
    body: JSON.stringify({ email: PERSON.email, password }),
  });

const repeat = async (times: number, request: () => Promise<Response>) => {
  const answers: { status: number; body: unknown }[] = [];
  while (answers.length < times) {
    const batch = Array.from({ length: Math.min(PARALLEL_REQUESTS, times - answers.length) }, async () => {
      const response = await request();
      return { status: response.status, body: await response.json() };
    });
    answers.push(...(await Promise.all(batch)));
  }
  return answers;
};

const statusesOf = (answers: { status: number }[]) => [...new Set(answers.map(({ status }) => status))];

const expectLimited = async (response: Response) => {
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toMatch(/^([1-9]|[1-5]\d|60)$/);
  expect(await response.json()).toEqual(TOO_MANY_REQUESTS_BODY);
};

const sessionCount = async () => {
  const result = await client.query("SELECT count(*)::int AS total FROM session");
  return result.rows[0].total as number;
};

beforeAll(async () => {
  await waitForServices();
  client = createClient();
  await client.connect();
  await cleanDatabase(client);
  await applyMigrations();
  await registerAndActivate(PERSON);
});

afterAll(async () => {
  await client.end();
});

describe("120 requests per minute from one client address", () => {
  test("120 wrong passwords answer 401 and the next one 429", async () => {
    const address = newAddress();

    const answers = await repeat(LIMIT, () => login(address, "not-the-password"));

    expect(answers).toEqual(Array(LIMIT).fill({ status: 401, body: UNAUTHORIZED_BODY }));
    await expectLimited(await login(address, "not-the-password"));
  });

  test("a limited address cannot log in with the right password, and another address can", async () => {
    const address = newAddress();
    await repeat(LIMIT, () => getUnknownPath(address));
    const sessionsBefore = await sessionCount();

    const limited = await login(address, PERSON.password);

    await expectLimited(limited);
    expect(limited.headers.getSetCookie()).toEqual([]);
    expect(await sessionCount()).toBe(sessionsBefore);

    const other = await login(newAddress(), PERSON.password);
    expect(other.status).toBe(200);
    expect(await sessionCount()).toBe(sessionsBefore + 1);
  });

  test("every route adds to the same count and is refused once it is full", async () => {
    const address = newAddress();

    expect(statusesOf(await repeat(40, () => getStatus(address)))).toEqual([200]);
    expect(statusesOf(await repeat(10, () => login(address, "not-the-password")))).toEqual([401]);
    expect(statusesOf(await repeat(70, () => getUnknownPath(address)))).toEqual([404]);

    await expectLimited(await getStatus(address));
    await expectLimited(await login(address, "not-the-password"));
    await expectLimited(await getUnknownPath(address));
    await expectLimited(await send(GOOGLE_CALLBACK_PATH, address));
    await expectLimited(await send("/api/v1/session/login", address, { method: "POST", body: "{not json" }));
  });

  test("the invite route answers its 404 under the limit and 429 over it", async () => {
    const address = newAddress();

    const answers = await repeat(LIMIT, () => postInvitation(address));

    expect(answers).toEqual(Array(LIMIT).fill({ status: 404, body: NOT_FOUND_BODY }));
    await expectLimited(await postInvitation(address));
  });

  test("addresses written in front of the one the proxy adds do not open a new count", async () => {
    const address = newAddress();
    await repeat(LIMIT, () => getUnknownPath(`${newAddress()}, ${address}`));

    await expectLimited(await getUnknownPath(`${newAddress()}, ${address}`));
  });

  test("130 direct requests are never limited", async () => {
    expect(statusesOf(await repeat(130, () => getStatus()))).toEqual([200]);
  });
});

describe("clientAddress", () => {
  test.each<[string, string | undefined, string]>([
    ["the only address", "203.0.113.7", "203.0.113.7"],
    ["the last address", "198.51.100.1, 203.0.113.7", "203.0.113.7"],
    ["the TCP peer when there is no address", undefined, "172.18.0.5"],
    ["the TCP peer when the last address is empty", "203.0.113.7, ", "172.18.0.5"],
  ])("is %s", (_, forwardedFor, expected) => {
    const headers = forwardedFor === undefined ? { via: "2.0 Caddy" } : { "x-forwarded-for": forwardedFor };

    expect(clientAddress({ remoteAddress: "172.18.0.5", headers })).toBe(expected);
  });
});

describe("the request counter, on a controlled clock", () => {
  const start = () => {
    const clock = { now: 5_000 };
    return { clock, counter: createRequestCounter(() => clock.now) };
  };

  const fill = (counter: ReturnType<typeof createRequestCounter>, address: string) =>
    Array.from({ length: LIMIT }, () => counter.secondsToWait(address));

  test("the wait counts down and the address is served again after 60 seconds", () => {
    const { clock, counter } = start();
    expect(fill(counter, "203.0.113.1")).toEqual(Array(LIMIT).fill(0));
    expect(counter.secondsToWait("203.0.113.1")).toBe(60);

    clock.now += 15_500;
    expect(counter.secondsToWait("203.0.113.1")).toBe(45);
    clock.now += 44_499;
    expect(counter.secondsToWait("203.0.113.1")).toBe(1);

    clock.now += 1;
    expect(fill(counter, "203.0.113.1")).toEqual(Array(LIMIT).fill(0));
    expect(counter.secondsToWait("203.0.113.1")).toBe(60);
  });

  test("ended windows are forgotten and running ones are kept", () => {
    const { clock, counter } = start();
    for (let index = 0; index < 5_000; index += 1) {
      counter.secondsToWait(`old-${index}`);
    }
    clock.now += 30_000;
    fill(counter, "203.0.113.2");
    expect(counter.size()).toBe(5_001);

    clock.now += 30_000;
    expect(counter.secondsToWait("203.0.113.2")).toBe(30);
    expect(counter.size()).toBe(1);

    clock.now += 60_000;
    counter.secondsToWait("203.0.113.3");
    expect(counter.size()).toBe(1);
  });
});
