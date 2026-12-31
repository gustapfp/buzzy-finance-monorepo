import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";
import { setPluggyFake } from "../utils";
import type { PluggyFakeAnswer } from "../utils";
import type { ProbeOperations } from "./gatewayProbe";

export const API_ROOT = join(__dirname, "..", "..", "..", "..", "..");

const PRELOADS = [
  "tsx",
  "./app/tests/v1/api/pluggy/networkRecorder.mjs",
  "./app/tests/fakes/googleTokenEndpoint.mjs",
  "./app/tests/fakes/pluggyApi.mjs",
];

type Reply = { value?: unknown; error?: string };
export type Settled = { state: string; result?: Record<string, unknown>; error?: string };
export type LogLine = Record<string, unknown>;

export class Probe {
  private stdout = "";
  private stderr = "";

  private constructor(private readonly child: ChildProcess) {
    child.stdout?.on("data", (chunk) => (this.stdout += chunk));
    child.stderr?.on("data", (chunk) => (this.stderr += chunk));
  }

  static async open(env: Record<string, string> = {}): Promise<Probe> {
    const child = spawn(
      process.execPath,
      [...PRELOADS.flatMap((preload) => ["--import", preload]), join(__dirname, "gatewayProbe.ts")],
      {
        cwd: API_ROOT,
        // The production level and format: the suite's `silent` would make "not in the output" always true.
        env: { ...process.env, NODE_ENV: "production", LOG_LEVEL: "info", ...env },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      },
    );
    const probe = new Probe(child);
    await probe.reply();
    return probe;
  }

  async close(): Promise<void> {
    const exited = once(this.child, "exit");
    this.child.kill();
    await exited;
  }

  async run<Name extends keyof ProbeOperations>(
    operation: Name,
    ...args: Parameters<ProbeOperations[Name]>
  ): Promise<Awaited<ReturnType<ProbeOperations[Name]>>> {
    const reply = this.reply();
    this.child.send({ operation, args });
    return (await reply) as Awaited<ReturnType<ProbeOperations[Name]>>;
  }

  async peek(call: number): Promise<Settled> {
    return (await this.run("peek", call)) as Settled;
  }

  async resultOf(call: number): Promise<Record<string, unknown>> {
    const settled = await this.peek(call);
    if (settled.state !== "resolved" || !settled.result) {
      throw new Error(`call ${call} is ${settled.state} ${settled.error ?? ""}`);
    }
    return settled.result;
  }

  // Everything written to stdout and stderr since the last time it was asked.
  async output(): Promise<string> {
    const mark = randomUUID();
    await this.run("mark", mark);
    while (!this.stdout.includes(mark) || !this.stderr.includes(mark)) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    const written = [this.stdout, this.stderr].map((stream) => stream.split(mark)[0]).join("");
    this.stdout = "";
    this.stderr = "";
    return written;
  }

  private async reply(): Promise<unknown> {
    const settled = new AbortController();
    const { signal } = settled;
    const outcome = await Promise.race([
      once(this.child, "message", { signal }).then(([message]) => message as Reply),
      once(this.child, "exit", { signal }).then(() => ({ error: `the probe exited: ${this.stderr}` }) as Reply),
    ]).finally(() => settled.abort());
    if (outcome.error !== undefined) {
      throw new Error(outcome.error);
    }
    return outcome.value;
  }
}

export const logLines = (output: string): LogLine[] =>
  output
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as LogLine);

export const gatewayFields = ({ level, time, pid, hostname, msg, ...fields }: LogLine): LogLine => {
  expect([level, time, pid, hostname, msg]).not.toContain(undefined);
  return fields;
};

export const newSecret = (): string => `pluggy_sk_${randomBytes(24).toString("hex")}`;
export const newKey = (): string => `key-${randomBytes(24).toString("hex")}`;

export type Person = { clientId: string; clientSecret: string; apiKey: string; itemId: string };

export const newPerson = (): Person => ({
  clientId: randomUUID(),
  clientSecret: newSecret(),
  apiKey: newKey(),
  itemId: randomUUID(),
});

export const keyAnswer = (person: Person) => ({ status: 200, body: { apiKey: person.apiKey } });

export const newNumber = (): string => `${randomInt(10_000_000, 100_000_000)}-${randomInt(10)}`;

export const newAccount = (subtype: string, fields: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  type: "BANK",
  subtype,
  number: newNumber() as unknown,
  name: `Account ${randomInt(1000)}`,
  ...fields,
});

export const accountsPage = (accounts: object[], { page = 1, totalPages = 1 } = {}) => ({
  status: 200,
  body: { page, total: accounts.length, totalPages, results: accounts },
});

type Answers = { auth?: PluggyFakeAnswer; item?: PluggyFakeAnswer; accounts?: PluggyFakeAnswer };

export const stateOf = (person: Person, { auth = keyAnswer(person), item, accounts }: Answers = {}) => ({
  [person.clientId]: {
    secret: person.clientSecret,
    auth,
    items: item === undefined ? {} : { [person.itemId]: item },
    accounts: accounts === undefined ? {} : { [person.itemId]: accounts },
  },
});

export const credentialsOf = ({ clientId, clientSecret }: Person) => ({ clientId, clientSecret });

// Opens a session for the person, then leaves the fake with the given answers and an empty list of requests.
export const openSession = async (probe: Probe, person: Person): Promise<number> => {
  setPluggyFake({ clients: stateOf(person) });
  const session = await probe.run("authenticate", credentialsOf(person));
  expect((await probe.peek(session)).result).toHaveProperty("outcome", "healthy");
  return session;
};

export const OPERATIONS = ["authenticate", "read_item"] as const;
export type Operation = (typeof OPERATIONS)[number];

// Leaves the fake with `answer` for one of the two calls and returns what starts that call.
export const prepareCall = async (operation: Operation, probe: Probe, person: Person, answer: PluggyFakeAnswer) => {
  if (operation === "authenticate") {
    setPluggyFake({ clients: stateOf(person, { auth: answer }) });
    return () => probe.run("authenticate", credentialsOf(person));
  }
  const session = await openSession(probe, person);
  setPluggyFake({ clients: stateOf(person, { item: answer }) });
  return () => probe.run("readItem", session, person.itemId);
};

export const startCall = async (operation: Operation, probe: Probe, person: Person, answer: PluggyFakeAnswer) => {
  const start = await prepareCall(operation, probe, person, answer);
  return await start();
};

export const goodAnswer = (operation: Operation, person: Person) =>
  operation === "authenticate"
    ? keyAnswer(person)
    : { status: 200, body: { status: "UPDATED", executionStatus: "SUCCESS", consentExpiresAt: null } };
