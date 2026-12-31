import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "pg";
import { randomUUID } from "crypto";
import { createClient } from "infra/database/database";
import type { CategoryResponseBody } from "api/v1/categories/types";
import type { LoginResponseBody } from "api/v1/session/types";

const MIGRATIONS_URL = `${process.env.BASE_URL}/api/v1/migrations`;
const USERS_ENDPOINT_URL = `${process.env.BASE_URL}/api/v1/user`;
const SESSION_ENDPOINT_URL = `${process.env.BASE_URL}/api/v1/session`;
const INVITATIONS_ENDPOINT_URL = `${process.env.BASE_URL}/api/v1/invitations`;

const GOOGLE_START_URL = `${process.env.BASE_URL}/api/v1/session/login/google`;
const GOOGLE_CALLBACK_URL = `${process.env.BASE_URL}/api/auth/callback/google`;
const EMAIL_URL = `http://${process.env.EMAIL_HTTP_HOST}:${process.env.EMAIL_HTTP_PORT}`;
export const cleanDatabase = async (client: Client): Promise<void> => {
  await client.query("DROP SCHEMA IF EXISTS public CASCADE;");
  await client.query("CREATE SCHEMA public;");
};

const API_ROOT = join(__dirname, "..", "..", "..", "..");

export const migrationNames = (): string[] =>
  readdirSync(join(API_ROOT, "app", "infra", "migrations"))
    .filter((file) => file.endsWith(".ts"))
    .sort();

export const applyMigrationsBefore = async (migration: string): Promise<void> => {
  const index = migrationNames().findIndex((name) => name.includes(migration));
  if (index < 1) {
    throw new Error(`migration not found or first: ${migration}`);
  }
  await promisify(execFile)(
    join(API_ROOT, "node_modules", ".bin", "node-pg-migrate"),
    ["-j", "ts", "-m", "./app/infra/migrations", "up", String(index)],
    { cwd: API_ROOT, env: { ...process.env, NODE_OPTIONS: "--import tsx" } },
  );
};

const TSX = join(API_ROOT, "node_modules", ".bin", "tsx");
const AUTH_PROBE = join(__dirname, "auth", "authProbe.ts");

// Runs authProbe.ts under tsx in a child process with the suite's environment plus the overrides;
// an override of `undefined` removes that variable.
export const runAuthProbe = async <T>(mode: string, overrides: Record<string, string | undefined> = {}): Promise<T> => {
  const env: NodeJS.ProcessEnv = { ...process.env, LOG_LEVEL: "silent" };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  const { stdout } = await promisify(execFile)(TSX, [AUTH_PROBE, mode], { cwd: API_ROOT, env });
  const line = stdout
    .split("\n")
    .reverse()
    .find((l) => l.startsWith("PROBE:"));
  if (!line) {
    throw new Error(`probe printed no result: ${stdout}`);
  }
  return JSON.parse(line.slice("PROBE:".length)) as T;
};

export const applyMigrations = async (): Promise<void> => {
  const response = await fetch(MIGRATIONS_URL, { method: "POST" });
  if (!response.ok) {
    throw new Error(`Failed to apply migrations: ${response.status}`);
  }
};

const randomId = (): string => randomUUID().replace(/-/g, "").slice(0, 12);

const createRandomUser = async (): Promise<any> => {
  const id = randomId();
  return {
    email: `user-${id}@test.com`,
    username: `user-${id}`,
    password: `Pass!${id}`,
  };
};

export const signUp = async (body: unknown) => {
  return await fetch(USERS_ENDPOINT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
};

// Sign-up only completes an invitation, so this invites the email first; its answer is not checked,
// because an email that already has a row is the case some tests want the sign-up to refuse.
export const createUser = async (body: any, withFaker = false) => {
  if (withFaker) {
    body = await createRandomUser();
  }
  if (typeof body?.email === "string") {
    await inviteUser(body.email);
  }
  return await signUp(body);
};

export const sendInvitation = async (
  body: unknown,
  { method = "POST", headers = {} }: { method?: string; headers?: Record<string, string> } = {},
) => {
  return await fetch(INVITATIONS_ENDPOINT_URL, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    ...(method === "GET" || method === "HEAD" ? {} : { body: JSON.stringify(body) }),
  });
};

export const inviteUser = async (email: string) => {
  return await sendInvitation({ email });
};

export const getUserByUsername = async (username: string, cookie?: string, userAgent = "jest-test-agent") => {
  return await fetch(`${USERS_ENDPOINT_URL}/${username}`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": userAgent,
      ...(cookie && { Cookie: cookie }),
    },
  });
};

export const loginUser = async (credentials: { email: string; password: string }, userAgent = "jest-test-agent") => {
  return await fetch(`${SESSION_ENDPOINT_URL}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": userAgent },
    body: JSON.stringify(credentials),
  });
};

export const UNAUTHORIZED_BODY = {
  name: "unauthorized",
  message: "User Unauthorized to do this operation.",
  action: "Please try to login again or if you're facing any issue contact the support team.",
  status_code: 401,
};

export const FORBIDDEN_BODY = {
  name: "forbidden",
  message: "You can only change your own account.",
  action: "Use the username of the account you are logged in with.",
  status_code: 403,
};

export const EMAIL_REFUSED_BODY = {
  name: "validation_error",
  message: "These fields are not valid: email",
  action: "Fix the provided fields and try again.",
  status_code: 422,
};

export const NOT_FOUND_BODY = {
  name: "not_found_error",
  message: "Not found",
  action: "Check the address and try again.",
  status_code: 404,
};

export const NOT_INVITED_BODY = {
  name: "forbidden",
  message: "This email has not been invited.",
  action: "Ask for an invitation and try again.",
  status_code: 403,
};

export const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const extractSessionCookie = (response: Response): string => {
  const cookies = response.headers.getSetCookie?.() ?? [];
  const session = cookies.find((cookie) => cookie.includes("better-auth.session_token="));
  const setCookie = session ?? response.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0] ?? "";
};

type CaughtEmail = {
  id: string;
  subject: string;
  sender: string;
  recipients: string[];
  text: string;
};

export const listEmails = async (): Promise<CaughtEmail[]> => {
  const emailListResponse = await fetch(`${EMAIL_URL}/messages`);
  return (await emailListResponse.json()) as CaughtEmail[];
};

export const activationTokenFromEmail = (text: string): string => {
  const match = text.match(/https?:\/\/\S+/);
  const link = match?.[0];
  if (!link) {
    throw new Error("Activation link missing");
  }
  return new URL(link).searchParams.get("token") ?? "";
};

export const getCurrentUser = async (
  cookie?: string,
  headers: Record<string, string> = { "User-Agent": "jest-test-agent" },
) => {
  return await fetch(USERS_ENDPOINT_URL, {
    method: "GET",
    headers: {
      ...headers,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
};

export const resendActivation = async (email: string, cookie?: string) => {
  return await fetch(`${USERS_ENDPOINT_URL}/activate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify({ email }),
  });
};

export const registerAndActivate = async (body: { username: string; email: string; password: string }) => {
  await deleteAllEmails();
  const created = await createUser(body);
  const email = await getLastEmail();
  const token = activationTokenFromEmail(email.text);
  const activated = await activateUser(token);
  return { created, email, token, activated };
};

export const parseLoginBody = async (response: Response): Promise<LoginResponseBody> => {
  return (await response.json()) as LoginResponseBody;
};

export const activateUser = async (token: string, userAgent = "jest-test-agent") => {
  return await fetch(`${USERS_ENDPOINT_URL}/activate?${new URLSearchParams({ token })}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": userAgent,
    },
  });
};

export const updateUser = async (username: string, body: any, cookie?: string, userAgent = "jest-test-agent") => {
  return await fetch(`${USERS_ENDPOINT_URL}/${username}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": userAgent,
      ...(cookie && { Cookie: cookie }),
    },
    body: JSON.stringify(body),
  });
};

export const deleteAllEmails = async () => {
  await fetch(`${EMAIL_URL}/messages`, {
    method: "DELETE",
  });
};

export const getLastEmail = async () => {
  const emailListResponse = await fetch(`${EMAIL_URL}/messages`);
  const emailListBody = (await emailListResponse.json()) as CaughtEmail[];
  const lastEmailItem = emailListBody.pop();
  if (!lastEmailItem) {
    throw new Error("No email");
  }

  const emailTextResponse = await fetch(`${EMAIL_URL}/messages/${lastEmailItem.id}.plain`);
  const emailTextBody = await emailTextResponse.text();

  lastEmailItem.text = emailTextBody;
  return lastEmailItem;
};

export type GoogleClaims = {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
};

export const googleCode = (claims: GoogleClaims, codeChallenge?: string): string =>
  Buffer.from(
    JSON.stringify(codeChallenge === undefined ? claims : { ...claims, code_challenge: codeChallenge }),
  ).toString("base64url");

const cookieHeader = (response: Response): string =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0] ?? "")
    .join("; ");

export const startGoogleLogin = async (method = "GET") => {
  const response = await fetch(GOOGLE_START_URL, { method, redirect: "manual" });
  const location = response.headers.get("location") ?? "";
  const google = location.startsWith("https://") ? new URL(location) : undefined;
  const state = google?.searchParams.get("state") ?? "";
  const codeChallenge = google?.searchParams.get("code_challenge") ?? "";
  return { response, location, state, codeChallenge, cookie: cookieHeader(response) };
};

export const googleCallback = async (query: Record<string, string>, cookie?: string, method = "GET") => {
  const search = new URLSearchParams(query).toString();
  return await fetch(`${GOOGLE_CALLBACK_URL}${search ? `?${search}` : ""}`, {
    method,
    redirect: "manual",
    headers: cookie ? { Cookie: cookie } : {},
  });
};

export const signInWithGoogle = async (claims: GoogleClaims) => {
  const start = await startGoogleLogin();
  return await googleCallback({ code: googleCode(claims, start.codeChallenge), state: start.state }, start.cookie);
};

export const confirmUsername = async (body: unknown, cookie?: string) => {
  return await fetch(USERS_ENDPOINT_URL, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
};

export type PluggyAnswerBody = { status: number; headers?: Record<string, string>; body?: unknown };
export type PluggyFakeStep = PluggyAnswerBody | { fault: "network" | "hang" };
export type PluggyFakeAnswer = PluggyFakeStep | PluggyFakeStep[];
export type PluggyFakeState = {
  clients: Record<
    string,
    {
      secret: string;
      auth?: PluggyFakeAnswer;
      items: Record<string, PluggyFakeAnswer>;
      accounts?: Record<string, PluggyFakeAnswer>;
    }
  >;
};
export type PluggyFakeRequest = {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | null;
  aborted: boolean;
};

// `app/tests/fakes/pluggyApi.mjs` builds the same path in the process that calls Pluggy.
const PLUGGY_FAKE_FOLDER = join(
  tmpdir(),
  `buzzy-pluggy-fake-${createHash("sha256").update(API_ROOT).digest("hex").slice(0, 12)}`,
);
const PLUGGY_FAKE_REQUESTS = join(PLUGGY_FAKE_FOLDER, "requests.jsonl");

export const setPluggyFake = (state: PluggyFakeState): void => {
  mkdirSync(PLUGGY_FAKE_FOLDER, { recursive: true });
  const draft = join(PLUGGY_FAKE_FOLDER, "state.draft.json");
  writeFileSync(draft, JSON.stringify(state));
  renameSync(draft, join(PLUGGY_FAKE_FOLDER, "state.json"));
  writeFileSync(PLUGGY_FAKE_REQUESTS, "");
};

export const pluggyFakeRequests = (): PluggyFakeRequest[] => {
  if (!existsSync(PLUGGY_FAKE_REQUESTS)) {
    return [];
  }
  const requests = new Map<string, Partial<PluggyFakeRequest>>();
  for (const line of readFileSync(PLUGGY_FAKE_REQUESTS, "utf8").split("\n").filter(Boolean)) {
    const { id, slot, ...event } = JSON.parse(line) as { id: string; slot?: string } & Partial<PluggyFakeRequest>;
    if (slot === undefined) {
      requests.set(id, { ...requests.get(id), ...event });
    }
  }
  // An event of a request that an earlier state answered has no method: that request was already emptied.
  return [...requests.values()].filter((request): request is PluggyFakeRequest => request.method !== undefined);
};

export type TestPerson = { id: string; email: string; cookie: string };

export const signInNewPerson = async (client: Client, username: string): Promise<TestPerson> => {
  const credentials = { username, email: `${username}@test.com`, password: "SecurePass!123" };
  await registerAndActivate(credentials);
  const login = await loginUser(credentials);
  if (login.status !== 200) {
    throw new Error(`could not log in ${username}: ${login.status}`);
  }
  const user = await client.query("SELECT id FROM users WHERE email = $1", [credentials.email]);
  return { id: user.rows[0].id, email: credentials.email, cookie: extractSessionCookie(login) };
};

export const requestV1 = async (method: string, path: string, { cookie, body }: { cookie?: string; body?: unknown }) =>
  await fetch(`${process.env.BASE_URL}/api/v1${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const untilWaitingForALock = async (client: Client, waitEvent = "%"): Promise<void> => {
  for (let attempt = 0; attempt < 250; attempt += 1) {
    const waiting = await client.query(
      "SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND wait_event LIKE $1",
      [waitEvent],
    );
    if (waiting.rows.length > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("nothing waited for the lock");
};

// Commits what `hold` did only once `request` waits for it. `client` watches from outside the transaction, whose
// view of pg_stat_activity is frozen.
export const requestDuringTransaction = async <T>(
  client: Client,
  hold: (holder: Client) => Promise<unknown>,
  request: () => Promise<T>,
): Promise<T> => {
  const holder = createClient();
  await holder.connect();
  try {
    await holder.query("BEGIN");
    await hold(holder);
    const answer = request();
    await untilWaitingForALock(client);
    await holder.query("COMMIT");
    return await answer;
  } finally {
    await holder.end();
  }
};

// The request passes its own check and then meets the row at the unique constraint.
export const requestDuringInsert = async (
  client: Client,
  insert: { statement: string; values: unknown[] },
  request: () => Promise<Response>,
): Promise<Response> =>
  await requestDuringTransaction(client, (holder) => holder.query(insert.statement, insert.values), request);

export const listCategories = async (person: TestPerson, query = ""): Promise<CategoryResponseBody[]> => {
  const response = await requestV1("GET", `/categories${query}`, { cookie: person.cookie });
  if (response.status !== 200) {
    throw new Error(`could not list the categories: ${response.status}`);
  }
  return (await response.json()) as CategoryResponseBody[];
};

export const categoryNamed = async (person: TestPerson, name: string): Promise<CategoryResponseBody> => {
  const category = (await listCategories(person, "?archived=include")).find((candidate) => candidate.name === name);
  if (!category) {
    throw new Error(`no category named ${name}`);
  }
  return category;
};

export const createdRecord = async <T extends { id: string }>(
  person: TestPerson,
  path: string,
  body: Record<string, unknown>,
): Promise<T> => {
  const response = await requestV1("POST", path, { cookie: person.cookie, body });
  if (response.status !== 201) {
    throw new Error(`could not create ${JSON.stringify(body)} on ${path}: ${response.status}`);
  }
  return (await response.json()) as T;
};

export const callApi = async (
  method: string,
  path: string,
  { cookie, body, origin = process.env.BASE_URL }: { cookie?: string; body?: unknown; origin?: string } = {},
) =>
  await fetch(`${origin}/api/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) },
    // A string goes as it is, so that a test can send a body that is not JSON.
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

export const waitUntil = async (
  isDone: () => boolean | Promise<boolean>,
  failure: () => string,
  limitMs = 5000,
): Promise<void> => {
  const deadline = Date.now() + limitMs;
  while (!(await isDone())) {
    if (Date.now() > deadline) {
      throw new Error(failure());
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
