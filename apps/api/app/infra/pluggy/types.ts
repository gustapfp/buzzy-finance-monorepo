import type { PluggySession } from "./session";

export interface PluggyCredentials {
  clientId: string;
  clientSecret: string;
}

export type SecretReason = "secret_refused" | "secret_expired";

export type ItemReason = "item_unknown" | "authorization_expired" | "authorization_revoked" | "bank_needs_person";

export type AuthenticateResult =
  | { outcome: "healthy"; session: PluggySession }
  | { outcome: "person_must_act"; reason: SecretReason }
  | { outcome: "no_answer" };

export type ReadItemResult =
  | { outcome: "healthy"; consentExpiresAt: string | null }
  | { outcome: "person_must_act"; reason: ItemReason; consentExpiresAt: string | null }
  | { outcome: "try_later"; consentExpiresAt: string | null }
  | { outcome: "no_answer" };

export type AccountKind = "checking" | "savings" | "credit_card" | "unknown";

export interface PluggyAccount {
  id: string | null;
  kind: AccountKind;
  number: string | null;
  name: string | null;
}

export type ReadAccountsResult =
  | { outcome: "healthy"; accounts: PluggyAccount[] }
  | { outcome: "person_must_act"; reason: "item_unknown" }
  | { outcome: "no_answer" };

export interface PluggyRequest {
  method: "GET" | "POST";
  path: string;
  headers: Record<string, string>;
  body?: string;
}

// `status` is absent when Pluggy never answered. `complete` is false when the body did not arrive whole.
export interface PluggyAnswer {
  status?: number;
  complete: boolean;
  body: Record<string, unknown>;
}

export interface CallReport {
  operation: "authenticate" | "read_item" | "read_accounts";
  result: AuthenticateResult | ReadItemResult | ReadAccountsResult;
  answer: PluggyAnswer;
  // Values that never reach the log, even when Pluggy repeats them in a field that is logged.
  hidden: string[];
}
