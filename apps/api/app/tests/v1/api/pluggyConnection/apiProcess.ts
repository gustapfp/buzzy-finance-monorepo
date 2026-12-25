import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { API_ROOT } from "../pluggy/probeClient";
import { waitUntil } from "../utils";

const PRELOADS = ["tsx", "./app/tests/fakes/googleTokenEndpoint.mjs", "./app/tests/fakes/pluggyApi.mjs"];

const freePort = async (): Promise<number> => {
  const server = createServer().listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
};

const START_LIMIT_MS = 30_000;

// An API of the test's own, on a free port, whose output the test can read: the suite's API is silent.
export class ApiProcess {
  output = "";
  exitCode: number | null = null;

  private constructor(
    private readonly child: ChildProcess,
    readonly origin: string,
  ) {
    child.stdout?.on("data", (chunk) => (this.output += chunk));
    child.stderr?.on("data", (chunk) => (this.output += chunk));
    child.on("close", (code) => (this.exitCode = code ?? -1));
  }

  // Resolves when the API answers a request or has exited. A variable given as `undefined` is removed.
  static async start(overrides: Record<string, string | undefined>): Promise<ApiProcess> {
    const port = await freePort();
    const origin = `http://localhost:${port}`;
    const env = { ...process.env, PORT: String(port), BASE_URL: origin, LOG_LEVEL: "info", ...overrides };
    const child = spawn(
      process.execPath,
      [...PRELOADS.flatMap((preload) => ["--import", preload]), "app/api/server.ts"],
      { cwd: API_ROOT, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    const api = new ApiProcess(child, origin);
    try {
      await waitUntil(
        async () => api.exitCode !== null || (await api.answers()),
        () => `The API neither answered nor exited. Its output: ${api.output}`,
        START_LIMIT_MS,
      );
    } catch (err) {
      await api.stop();
      throw err;
    }
    return api;
  }

  // The log is written by another thread, so this asks for a page of its own and waits for its line.
  async outputSoFar(): Promise<string> {
    const mark = `/${randomUUID()}`;
    await fetch(`${this.origin}${mark}`);
    await waitUntil(
      () => this.output.includes(mark),
      () => `The API never logged the request for ${mark}`,
    );
    return this.output;
  }

  async stop() {
    if (this.exitCode === null) {
      this.child.kill();
      await once(this.child, "close");
    }
  }

  private async answers(): Promise<boolean> {
    return await fetch(`${this.origin}/api/v1/status`).then(
      ({ ok }) => ok,
      () => false,
    );
  }
}
