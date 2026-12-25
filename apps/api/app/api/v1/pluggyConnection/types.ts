import type { Request, Response } from "express";
import type { AuthenticateResult, ItemReason, PluggyAccount, ReadItemResult, SecretReason } from "infra/pluggy/types";

export interface PluggyConnection {
  id: string;
  client_id: string | null;
  client_secret: string | null;
  attention_reason: SecretReason | null;
  revision: number;
}

export type AuthenticateConnectionResult = AuthenticateResult | { outcome: "not_connected" };

export interface Bank {
  id: string;
  pluggy_item_id: string;
  attention_reason: ItemReason | null;
  consent_expires_at: Date | null;
  removed_at: Date | null;
  accounts_checked_at: Date | null;
}

export type ComparableAccount = Pick<PluggyAccount, "kind" | "number">;

export interface StoredBank extends Bank {
  accounts: ComparableAccount[];
}

export type FreshOutcome = ReadItemResult["outcome"];

export interface ComparedBank {
  // Buzzy's id of the bank.
  itemId: string;
  outcome: FreshOutcome;
}

export interface AccountsToSettle {
  // Buzzy's id of the bank.
  itemId: string;
  accounts: ComparableAccount[];
  comparedWith: ComparedBank[];
}

export type SettleAnswer = "repeated" | "unreadable" | "replaced" | "kept";

export type SettleDecision = { answer: Exclude<SettleAnswer, "replaced"> } | { answer: "replaced"; older: StoredBank };

export interface SettledAccounts {
  answer: SettleAnswer;
  // The row that is this bank afterwards.
  id: string;
}

export type ReadableItem = Exclude<ReadItemResult, { outcome: "no_answer" }>;

export interface BankToWrite {
  // Buzzy's id of the row that takes the item, absent for a new bank.
  id?: string;
  connectionId: string;
  pluggyItemId: string;
  item: ReadableItem;
}

export interface AddedBank {
  bank: BankResponseBody;
  isNew: boolean;
}

export interface BankToAdd {
  userId: string;
  connection: PluggyConnection;
  // Pluggy's id of the item.
  itemId: string;
  item: ReadableItem;
  // When the bank was removed, as it was before Pluggy was asked: null for a live bank, undefined for one never added.
  removedAtStart: Date | null | undefined;
  accounts?: PluggyAccount[];
  // The other banks read again on the way, by Pluggy's id of the item.
  others: Map<string, ReadItemResult>;
}

export type AddAttempt =
  | ({ state: "added" } & AddedBank)
  | { state: "repeated" }
  | { state: "needs_accounts" }
  | { state: "needs_items"; itemIds: string[] };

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

// --- POST items ---
export interface BankAddRequestBody {
  item_id?: unknown;
}
export type BankAddRequest = Request<Record<string, never>, unknown, BankAddRequestBody | undefined>;
export type BankAddResponse = Response<BankResponseBody>;
