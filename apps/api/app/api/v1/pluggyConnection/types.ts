import type { Request, Response } from "express";
import type { AuthenticateResult, ItemReason, SecretReason } from "infra/pluggy/types";

export interface PluggyConnection {
  id: string;
  client_id: string | null;
  client_secret: string | null;
  attention_reason: SecretReason | null;
  revision: number;
}

export type AuthenticateConnectionResult = AuthenticateResult | { outcome: "not_connected" };

// ------ SCHEMAS ------
export interface BankResponseBody {
  id: string;
  pluggy_item_id: string;
  attention_reason: ItemReason | null;
  consent_expires_at: string | null;
}

// --- GET ---
export interface PluggyConnectionResponseBody {
  client_id: string | null;
  attention_reason: SecretReason | null;
  items: BankResponseBody[];
}
export type PluggyConnectionResponse = Response<PluggyConnectionResponseBody>;

// --- PUT ---
export interface PluggyConnectionSaveRequestBody {
  client_id?: unknown;
  client_secret?: unknown;
}
export type PluggyConnectionSaveRequest = Request<
  Record<string, never>,
  unknown,
  PluggyConnectionSaveRequestBody | undefined
>;
