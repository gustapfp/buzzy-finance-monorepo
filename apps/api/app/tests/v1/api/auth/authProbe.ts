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

// The suite's shared server runs with the suite's environment, so this serves the real /api/v1 router
// from this process, whose environment the test controls, on a free port.
const serveV1 = async <T>(run: (baseURL: string) => Promise<T>): Promise<T> => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1", V1Router);
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  try {
    const { port } = server.address() as AddressInfo;
    return await run(`http://localhost:${port}/api/v1`);
  } finally {
    server.close();
  }
};

const login = () =>
  serveV1(async (baseURL) => {
    const response = await fetch(`${baseURL}/session/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "probe@test.com", password: "Probe!12345" }),
    });
    return { status: response.status };
  });

const answer = async (response: Response) => ({ status: response.status, body: await response.json() });

const signUp = () =>
  serveV1(async (baseURL) => {
    const post = (body: unknown) =>
      fetch(`${baseURL}/user`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    return {
      valid: await answer(await post({ username: "probeuser", email: "probe@test.com", password: "Probe!12345" })),
      shortPassword: await answer(await post({ username: "probeuser", email: "probe@test.com", password: "short" })),
      empty: await answer(await post({})),
      getUser: await answer(await fetch(`${baseURL}/user`)),
      patchUser: await answer(
        await fetch(`${baseURL}/user`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "probeuser" }),
        }),
      ),
    };
  });

// Better Auth answers a refused sign-up with a made-up user (its generic duplicate answer), so the caller
// reads the database, not this result, to see whether a row was written.
const signUpEmail = async () => {
  const auth = await getAuth();
  const email = "probe@test.com";
  try {
    await auth.api.signUpEmail({ body: { name: "probeuser", email, password: "Probe!12345" } });
    return { email, threw: false };
  } catch (err) {
    return { email, threw: true, error: err instanceof Error ? err.message : String(err) };
  }
};

const modes: Record<string, () => Promise<unknown>> = { signIn, buildAuth, login, signUp, signUpEmail };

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
