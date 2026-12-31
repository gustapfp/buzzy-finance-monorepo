// Runs under tsx in a child process with the Pluggy fake preloaded, because no route calls the gateway yet.
// The test drives it over IPC, so stdout and stderr hold only what the gateway writes.
import { mock } from "node:test";
import { inspect } from "node:util";
import pino from "pino";
import type { DestinationStream } from "pino";
import { logger } from "api/utils/logger";
import { pluggyGateway } from "infra/pluggy/pluggyGateway";
import type { AuthenticateResult, PluggyCredentials, ReadAccountsResult, ReadItemResult } from "infra/pluggy/types";

type GatewayResult = AuthenticateResult | ReadItemResult | ReadAccountsResult;

type Settled =
  | { state: "pending" }
  | { state: "resolved"; result: GatewayResult }
  | { state: "rejected"; error: string };

type FetchInput = Parameters<typeof fetch>[0];
type NetworkCall = { input: FetchInput; init?: RequestInit };

const calls: Settled[] = [];
const sent: { url: string; redirect: string | undefined }[] = [];
const networkCalls = (globalThis as unknown as { networkCalls: NetworkCall[] }).networkCalls;
const fakeFetch = globalThis.fetch;
const logStream = (logger as unknown as { [pino.symbols.streamSym]: DestinationStream })[pino.symbols.streamSym];

let shim: { kind: "none" | "late" | "endless"; ms: number } = { kind: "none", ms: 0 };

const lateAnswer = async (input: FetchInput, init: RequestInit | undefined) => {
  const answer = await fakeFetch(input, init);
  return await new Promise<Response>((resolve, reject) => {
    setTimeout(() => resolve(answer), shim.ms);
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });
};

const endlessBody = async (input: FetchInput, init: RequestInit | undefined) => {
  const answer = await fakeFetch(input, init);
  const start = (await answer.text()).slice(0, -1);
  const body = new ReadableStream({
    start: (controller) => {
      controller.enqueue(new TextEncoder().encode(start));
      init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
    },
  });
  return new Response(body, { status: answer.status, headers: answer.headers });
};

// The fake's state has no "answers after N seconds" and no "body that never ends".
globalThis.fetch = async (input, init) => {
  sent.push({ url: input instanceof Request ? input.url : String(input), redirect: init?.redirect });
  if (shim.kind === "late") {
    return await lateAnswer(input, init);
  }
  return shim.kind === "endless" ? await endlessBody(input, init) : await fakeFetch(input, init);
};

const settle = async () => {
  for (let round = 0; round < 20; round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const start = async (call: Promise<GatewayResult>) => {
  const id = calls.push({ state: "pending" }) - 1;
  call.then(
    (result) => (calls[id] = { state: "resolved", result }),
    (err) => (calls[id] = { state: "rejected", error: String(err) }),
  );
  await settle();
  return id;
};

const resultOf = (id: number) => {
  const call = calls[id];
  if (call?.state !== "resolved") {
    throw new Error(`call ${id} is ${call?.state}`);
  }
  return call.result;
};

const sessionOf = (id: number) => {
  const result = resultOf(id);
  if (!("session" in result)) {
    throw new Error(`call ${id} has no session`);
  }
  return result.session;
};

const describeResponse = async (response: Response) => ({ status: response.status, body: await response.text() });

const operations = {
  authenticate: (credentials: PluggyCredentials) => start(pluggyGateway.authenticate(credentials)),
  readItem: (session: number, itemId: string) => start(pluggyGateway.readItem(sessionOf(session), itemId)),
  readAccounts: (session: number, itemId: string) => start(pluggyGateway.readAccounts(sessionOf(session), itemId)),
  peek: async (id: number) => {
    await settle();
    return calls[id];
  },
  resultKeys: (id: number) => Object.keys(resultOf(id)),
  resultViews: (id: number) => [JSON.stringify(resultOf(id)), inspect(resultOf(id), { showHidden: true, depth: null })],
  sessionViews: (id: number) => {
    const session = sessionOf(id);
    return [
      JSON.stringify(session),
      String(session),
      inspect(session, { showHidden: true, depth: null }),
      JSON.stringify(Object.keys(session)),
    ];
  },
  freezeClock: (now: number) => mock.timers.enable({ apis: ["setTimeout", "Date"], now }),
  releaseClock: () => mock.timers.reset(),
  tick: async (ms: number) => {
    mock.timers.tick(ms);
    await settle();
  },
  answerWith: (kind: typeof shim.kind, ms = 0) => {
    shim = { kind, ms };
  },
  // What the gateway asked of `fetch` since the last time it was asked: the fake sees neither the origin nor `redirect`.
  sent: () => sent.splice(0),
  fetch: async (url: string, init?: RequestInit) => await describeResponse(await fakeFetch(url, init)),
  fetchInEveryForm: async (url: string, init: RequestInit) => [
    await describeResponse(await fakeFetch(url, init)),
    await describeResponse(await fakeFetch(new URL(url), init)),
    await describeResponse(await fakeFetch(new Request(url, init))),
  ],
  passesUntouched: async (url: string, init: RequestInit) => {
    const before = networkCalls.length;
    const response = await describeResponse(await fakeFetch(url, init));
    const [call, ...others] = networkCalls.slice(before);
    return { response, untouched: call?.input === url && call.init === init && others.length === 0 };
  },
  fetchError: async (url: string, init: RequestInit) =>
    await fakeFetch(url, init).then(
      () => "",
      (err) => inspect(err, { depth: null }),
    ),
  networkCalls: () => networkCalls.length,
  // pino writes to stdout asynchronously, so the mark goes through pino's own stream: written straight to stdout it
  // could arrive before a log line that came first.
  mark: (mark: string) => {
    logStream.write(`${mark}\n`);
    process.stderr.write(`${mark}\n`);
  },
};

export type ProbeOperations = typeof operations;

process.on("message", async ({ operation, args }: { operation: keyof ProbeOperations; args: unknown[] }) => {
  try {
    const run = operations[operation] as (...values: unknown[]) => unknown;
    process.send?.({ value: await run(...args) });
  } catch (err) {
    process.send?.({ error: String(err) });
  }
});

process.send?.({ value: "ready" });
