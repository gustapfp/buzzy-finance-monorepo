// Runs under tsx in a child process: Jest here cannot load Better Auth, which is ESM only.
import express from "express";
import type { AddressInfo } from "node:net";
import { getAuth } from "api/utils/auth";
import V1Router from "api/v1";
import { DB_POOL } from "infra/database/database";

const PROBE_PREFIX = "PROBE:";

const print = (result: unknown) => {
  process.stdout.write(`${PROBE_PREFIX}${JSON.stringify(result)}\n`);
};

const signIn = async () => {
  const auth = await getAuth();
  const result = await auth.api.signInSocial({ body: { provider: "google", callbackURL: "/" } });
  return { url: result.url };
};

const buildAuth = async () => {
  try {
    await getAuth();
    return { ok: true };
  } catch (err) {
    return { ok: false, isError: err instanceof Error, error: err instanceof Error ? err.message : String(err) };
  }
};

// The suite's shared server always has both Google values, so this serves the real /api/v1 router
// from this process, whose environment the test controls, on a free port.
const login = async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1", V1Router);
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://localhost:${port}/api/v1/session/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "probe@test.com", password: "Probe!12345" }),
    });
    return { status: response.status };
  } finally {
    server.close();
  }
};

const modes: Record<string, () => Promise<unknown>> = { signIn, buildAuth, login };

const main = async () => {
  const mode = process.argv[2] ?? "";
  const run = modes[mode];
  if (!run) {
    throw new Error(`unknown probe mode: ${mode}`);
  }
  print(await run());
  await DB_POOL.end();
};

void main();
