import { logger } from "api/utils/logger";
import { PluggySession } from "./session";
import type {
  AuthenticateResult,
  CallReport,
  ItemReason,
  PluggyAnswer,
  PluggyCredentials,
  PluggyRequest,
  ReadItemResult,
} from "./types";

const PLUGGY_URL = "https://api.pluggy.ai";
const ANSWER_LIMIT_MS = 30_000;
const LONGEST_WAIT_SECONDS = 60;

const PLUGGY_CODE = /^[A-Z0-9_]{1,64}$/;
// An unknown status can come in any spelling. Lowercase passes only without digits, so no id or secret does.
const UNKNOWN_STATUS = /^([A-Z0-9_]{1,64}|[A-Za-z_ -]{1,64})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i;

const STATUSES_THAT_NEED_THE_PERSON = ["LOGIN_ERROR", "WAITING_USER_INPUT", "WAITING_USER_ACTION"];
const OUTDATED_CODES_THAT_NEED_THE_PERSON = ["USER_AUTHORIZATION_PENDING", "ACCOUNT_NEEDS_ACTION"];

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

const parseBody = (text: string): Record<string, unknown> => {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return {};
  }
};

const secondsToWait = (response: Response): number | null => {
  const header = response.headers.get("retry-after") ?? "";
  const seconds = /^\d+$/.test(header) ? Number(header) : Infinity;
  return response.status === 429 && seconds <= LONGEST_WAIT_SECONDS ? seconds : null;
};

const wait = (seconds: number) =>
  seconds === 0 ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

const attempt = async (request: PluggyRequest, mayWait: boolean): Promise<PluggyAnswer | { retryIn: number }> => {
  const abort = new AbortController();
  const limit = setTimeout(() => abort.abort(), ANSWER_LIMIT_MS);
  let status: number | undefined;
  try {
    const response = await fetch(`${PLUGGY_URL}${request.path}`, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      // A followed redirect would carry the secret or the key to an address Pluggy names.
      redirect: "manual",
      signal: abort.signal,
    });
    const retryIn = mayWait ? secondsToWait(response) : null;
    if (retryIn !== null) {
      response.body?.cancel().catch(() => undefined);
      return { retryIn };
    }
    status = response.status;
    return { status, complete: true, body: parseBody(await response.text()) };
  } catch {
    // The error is dropped on purpose: it can hold the request headers.
    return { status, complete: false, body: {} };
  } finally {
    clearTimeout(limit);
  }
};

const send = async (request: PluggyRequest): Promise<PluggyAnswer> => {
  const first = await attempt(request, true);
  if (!("retryIn" in first)) {
    return first;
  }
  await wait(first.retryIn);
  return (await attempt(request, false)) as PluggyAnswer;
};

const report = ({ operation, result, answer, hidden }: CallReport) => {
  if (result.outcome === "healthy") {
    return;
  }
  const loggable = (value: unknown, shape: RegExp): string | undefined =>
    typeof value === "string" && shape.test(value) && !hidden.some((secret) => secret && value.includes(secret))
      ? value
      : undefined;
  const itemWithoutOutcome = operation === "read_item" && answer.status === 200 && result.outcome === "no_answer";
  const fields = {
    operation,
    outcome: result.outcome,
    reason: "reason" in result ? result.reason : undefined,
    http_status: answer.status,
    pluggy_code: loggable(answer.body.codeDescription, PLUGGY_CODE),
    ...(itemWithoutOutcome && {
      item_status: loggable(answer.body.status, UNKNOWN_STATUS),
      execution_status: loggable(answer.body.executionStatus, UNKNOWN_STATUS),
    }),
  };
  logger.warn(fields, "Pluggy call did not end healthy");
};

const authenticateResult = ({ status, body }: PluggyAnswer): AuthenticateResult => {
  const code = body.codeDescription;
  if (status === 200 && typeof body.apiKey === "string" && body.apiKey !== "") {
    return { outcome: "healthy", session: new PluggySession(body.apiKey) };
  }
  if (status === 401 && code === "CLIENT_SECRET_EXPIRED") {
    return { outcome: "person_must_act", reason: "secret_expired" };
  }
  if (
    (status === 401 && (code === "CLIENT_KEYS_UNAUTHORIZED" || code === "CLIENT_DISABLED")) ||
    (status === 400 && code === "INVALID_PARAMETERS")
  ) {
    return { outcome: "person_must_act", reason: "secret_refused" };
  }
  return { outcome: "no_answer" };
};

const toInstant = (value: unknown): string | null => {
  const [, year, month, day] = (typeof value === "string" && DATE_TIME.exec(value)) || [];
  // JavaScript reads February 30 as March 2.
  const dayExists = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDate() === Number(day);
  const instant = new Date(value as string);
  return dayExists && !Number.isNaN(instant.getTime()) ? instant.toISOString() : null;
};

const itemResult = (item: Record<string, unknown>): ReadItemResult => {
  const { status } = item;
  if (typeof status !== "string") {
    return { outcome: "no_answer" };
  }
  const consentExpiresAt = toInstant(item.consentExpiresAt);
  const codes = [item.executionStatus, asRecord(item.error).code];
  const personMustAct = (reason: ItemReason): ReadItemResult => ({
    outcome: "person_must_act",
    reason,
    consentExpiresAt,
  });

  const consentEnded = consentExpiresAt !== null && Date.parse(consentExpiresAt) < Date.now();
  if (consentEnded || (status === "LOGIN_ERROR" && codes.includes("USER_AUTHORIZATION_EXPIRED"))) {
    return personMustAct("authorization_expired");
  }
  if (codes.includes("USER_AUTHORIZATION_REVOKED")) {
    return personMustAct("authorization_revoked");
  }
  if (
    STATUSES_THAT_NEED_THE_PERSON.includes(status) ||
    (status === "OUTDATED" && OUTDATED_CODES_THAT_NEED_THE_PERSON.some((code) => codes.includes(code)))
  ) {
    return personMustAct("bank_needs_person");
  }
  if (status === "UPDATING" || status === "OUTDATED") {
    return { outcome: "try_later", consentExpiresAt };
  }
  return status === "UPDATED" ? { outcome: "healthy", consentExpiresAt } : { outcome: "no_answer" };
};

const readItemResult = ({ status, complete, body }: PluggyAnswer): ReadItemResult => {
  // A refusal whose body did not arrive may be about the key, so it never blames the person.
  if (!complete || status === undefined) {
    return { outcome: "no_answer" };
  }
  if (status === 200) {
    return itemResult(body);
  }
  const aboutTheKey = status === 401 || status === 429 || body.codeDescription === "CLIENT_IP_NOT_ALLOWED";
  if (status >= 400 && status < 500 && !aboutTheKey) {
    return { outcome: "person_must_act", reason: "item_unknown", consentExpiresAt: null };
  }
  return { outcome: "no_answer" };
};

const authenticate = async ({ clientId, clientSecret }: PluggyCredentials): Promise<AuthenticateResult> => {
  const answer = await send({
    method: "POST",
    path: "/auth",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  const result = authenticateResult(answer);
  report({ operation: "authenticate", result, answer, hidden: [clientId, clientSecret] });
  return result;
};

const readItem = async (session: PluggySession, itemId: string): Promise<ReadItemResult> => {
  const apiKey = PluggySession.apiKeyOf(session);
  const answer = await send({
    method: "GET",
    path: `/items/${encodeURIComponent(itemId)}`,
    headers: { "X-API-KEY": apiKey },
  });
  const result = readItemResult(answer);
  report({ operation: "read_item", result, answer, hidden: [apiKey, itemId] });
  return result;
};

export const pluggyGateway = { authenticate, readItem };
