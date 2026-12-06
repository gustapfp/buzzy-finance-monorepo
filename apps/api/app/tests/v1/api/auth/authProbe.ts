// Runs under tsx in a child process: Jest here cannot load Better Auth, which is ESM only.
import type { Request, Response } from "express";
import { getAuth } from "api/utils/auth";
import { loginController } from "api/v1/session/controller";
import { DB_POOL } from "infra/database/database";
import type { LoginRequest } from "api/v1/session/types";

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
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
};

const login = async () => {
  let statusCode = 0;
  const response = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;
  const request = {
    body: { email: "probe@test.com", password: "Probe!12345" },
    headers: {},
  } as unknown as Request;
  await loginController(request as LoginRequest, response);
  return { status: statusCode };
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
