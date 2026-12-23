import { authenticateResult, readItemResult, report, send } from "./helpers";
import { PluggySession } from "./session";
import type { AuthenticateResult, PluggyCredentials, ReadItemResult } from "./types";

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
