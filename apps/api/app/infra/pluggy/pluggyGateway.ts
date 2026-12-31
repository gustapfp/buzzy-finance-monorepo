import { authenticateResult, readAccountsResult, readItemResult, report, send } from "./helpers";
import { PluggySession } from "./session";
import type { AuthenticateResult, PluggyAccount, PluggyCredentials, ReadAccountsResult, ReadItemResult } from "./types";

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

const readAccounts = async (session: PluggySession, itemId: string): Promise<ReadAccountsResult> => {
  const apiKey = PluggySession.apiKeyOf(session);
  const accounts: PluggyAccount[] = [];
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ itemId, ...(page > 1 && { page: String(page) }) });
    const answer = await send({ method: "GET", path: `/accounts?${query}`, headers: { "X-API-KEY": apiKey } });
    const result = readAccountsResult(answer);
    if (result.outcome !== "healthy") {
      report({ operation: "read_accounts", result, answer, hidden: [apiKey, itemId] });
      return result;
    }
    accounts.push(...result.accounts);
    if (page >= Number(answer.body.totalPages)) {
      return { outcome: "healthy", accounts };
    }
  }
};

export const pluggyGateway = { authenticate, readItem, readAccounts };
