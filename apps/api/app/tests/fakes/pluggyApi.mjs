// Test-only preload (`--import`), loaded after the Google fake by the `test` and `watch` scripts and never by
// `dev` or `start`. Plain JavaScript for the same reason as the Google fake.
// It answers every request to Pluggy's address inside the process that sends it, from a state file that a test
// writes with `setPluggyFake`. The file is read on every request, so a new state needs no restart. What it
// receives goes to a second file, one JSON line per event, that `pluggyFakeRequests` reads.
// State: { clients: { [clientId]: { secret, auth?, items: { [itemId]: answer }, accounts?: { [itemId]: answer } } } }.
// An answer is
// { status, headers, body } in Pluggy's wire format (a string body is sent as it is), { fault: "network" },
// { fault: "hang" }, or a list of those served one per request, the last one repeating.
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGGY_HOST = "api.pluggy.ai";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// `utils.ts` builds the same path: one folder per checkout, so two worktrees never share a state.
const API_ROOT = fileURLToPath(new URL("../../../", import.meta.url)).replace(/\/$/, "");
const FOLDER = join(tmpdir(), `buzzy-pluggy-fake-${createHash("sha256").update(API_ROOT).digest("hex").slice(0, 12)}`);
const STATE_FILE = join(FOLDER, "state.json");
const REQUESTS_FILE = join(FOLDER, "requests.jsonl");

const clientOfKey = new Map();

const readIfPresent = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
};

const record = (event) => {
  mkdirSync(FOLDER, { recursive: true });
  appendFileSync(REQUESTS_FILE, `${JSON.stringify(event)}\n`);
};

const own = (object, key) => (object && Object.hasOwn(object, key) ? object[key] : undefined);

const refusal = (status, codeDescription) => ({
  status,
  body: { code: status, codeDescription, message: "Refused by the Pluggy fake" },
});

const nextAnswer = (answer, id, slot) => {
  if (!Array.isArray(answer)) {
    return answer;
  }
  const served = (readIfPresent(REQUESTS_FILE) ?? "")
    .split("\n")
    .filter((line) => line && JSON.parse(line).slot === slot).length;
  record({ id, slot });
  return answer[Math.min(served, answer.length - 1)];
};

const answerAuth = (state, id, text) => {
  let credentials;
  try {
    credentials = JSON.parse(text);
  } catch {
    credentials = null;
  }
  const clientId = credentials?.clientId;
  const client = own(state.clients, clientId);
  if (!client || client.secret !== credentials.clientSecret) {
    return refusal(401, "CLIENT_KEYS_UNAUTHORIZED");
  }
  const answer =
    client.auth === undefined
      ? { status: 200, body: { apiKey: randomUUID() } }
      : nextAnswer(client.auth, id, `${clientId}/auth`);
  if (answer.status === 200 && typeof answer.body?.apiKey === "string") {
    clientOfKey.set(answer.body.apiKey, clientId);
  }
  return answer;
};

// Pluggy documents the status of this refusal and not its codeDescription.
const KEY_REFUSED = { status: 401, body: { code: 401, message: "Refused by the Pluggy fake" } };

const answerItem = (state, id, url, apiKey) => {
  const clientId = clientOfKey.get(apiKey);
  if (clientId === undefined) {
    return KEY_REFUSED;
  }
  const itemId = url.pathname.slice("/items/".length);
  if (url.search || !UUID.test(itemId)) {
    return refusal(400, "INVALID_PARAMETERS");
  }
  const answer = own(own(state.clients, clientId)?.items, itemId);
  return answer === undefined ? refusal(404, "ITEM_NOT_FOUND") : nextAnswer(answer, id, `${clientId}/items/${itemId}`);
};

const answerAccounts = (state, id, url, apiKey) => {
  const clientId = clientOfKey.get(apiKey);
  if (clientId === undefined) {
    return KEY_REFUSED;
  }
  const itemId = url.searchParams.get("itemId") ?? "";
  const isKnown = [...url.searchParams.keys()].every((name) => name === "itemId" || name === "page");
  if (!isKnown || !UUID.test(itemId)) {
    return refusal(400, "INVALID_PARAMETERS");
  }
  const answer = own(own(state.clients, clientId)?.accounts, itemId);
  return answer === undefined
    ? refusal(404, "ITEM_NOT_FOUND")
    : nextAnswer(answer, id, `${clientId}/accounts/${itemId}`);
};

const networkError = (request) =>
  Object.assign(new TypeError("fetch failed"), {
    code: "ECONNRESET",
    request: { url: request.url, headers: Object.fromEntries(request.headers) },
  });

const toResponse = ({ status, headers, body }) => {
  const isText = typeof body === "string";
  return new Response(body === undefined || isText ? body : JSON.stringify(body), {
    status,
    headers: { ...(!isText && { "Content-Type": "application/json" }), ...headers },
  });
};

const answerPluggy = async (request, signal) => {
  const id = randomUUID();
  const url = new URL(request.url);
  record({
    id,
    method: request.method,
    path: `${url.pathname}${url.search}`,
    headers: Object.fromEntries(request.headers),
    body: null,
    aborted: false,
  });
  const text = await request.text();
  if (text) {
    record({ id, body: text });
  }

  const state = JSON.parse(readIfPresent(STATE_FILE) ?? "{}");
  let answer = refusal(404, "NOT_FOUND");
  if (request.method === "POST" && url.pathname === "/auth") {
    answer = answerAuth(state, id, text);
  } else if (request.method === "GET" && /^\/items\/[^/]+$/.test(url.pathname)) {
    answer = answerItem(state, id, url, request.headers.get("x-api-key"));
  } else if (request.method === "GET" && url.pathname === "/accounts") {
    answer = answerAccounts(state, id, url, request.headers.get("x-api-key"));
  }

  if (answer.fault === "network") {
    throw networkError(request);
  }
  if (answer.fault === "hang") {
    return new Promise((_, reject) => {
      const abort = () => {
        record({ id, aborted: true });
        reject(signal.reason);
      };
      if (signal?.aborted) {
        abort();
      } else {
        signal?.addEventListener("abort", abort, { once: true });
      }
    });
  }
  return toResponse(answer);
};

const isForPluggy = (input) => {
  const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
  return URL.canParse(url) && new URL(url).hostname === PLUGGY_HOST;
};

const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) =>
  isForPluggy(input) ? answerPluggy(new Request(input, init), init?.signal ?? input.signal) : realFetch(input, init);
