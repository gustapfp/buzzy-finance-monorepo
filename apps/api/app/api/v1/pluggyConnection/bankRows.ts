import type { ClientBase } from "pg";
import { comparableAccounts } from "./compareBanks";
import {
  DELETE_ACCOUNTS_STATEMENT,
  INSERT_ACCOUNTS_STATEMENT,
  INSERT_BANK_STATEMENT,
  LIST_BANKS_WITH_ACCOUNTS_STATEMENT,
  MARK_ACCOUNTS_CHECKED_STATEMENT,
  RETIRE_BANKS_STATEMENT,
  UPDATE_BANK_STATEMENT,
} from "./consts";
import type { Bank, BankToWrite, ComparableAccount, StoredBank } from "./types";

// Every bank of a connection, removed ones included, the one added last first.
export const banksOf = async (connectionId: string, client: ClientBase): Promise<StoredBank[]> => {
  const result = await client.query(LIST_BANKS_WITH_ACCOUNTS_STATEMENT, [connectionId]);
  return result.rows;
};

// The one place that writes a bank being added, added again, replaced or restored.
export const writeBank = async (bank: BankToWrite, client: ClientBase): Promise<Bank> => {
  const { id, connectionId, pluggyItemId, item } = bank;
  const values = [
    pluggyItemId,
    item.outcome === "person_must_act" ? item.reason : null,
    item.consentExpiresAt === null ? null : new Date(item.consentExpiresAt),
    item.outcome === "try_later",
  ];
  const result =
    id === undefined
      ? await client.query(INSERT_BANK_STATEMENT, [connectionId, ...values])
      : await client.query(UPDATE_BANK_STATEMENT, [id, ...values]);
  return result.rows[0];
};

export const storeAccounts = async (bankId: string, accounts: ComparableAccount[], client: ClientBase) => {
  const known = comparableAccounts(accounts);
  await client.query(DELETE_ACCOUNTS_STATEMENT, [bankId]);
  await client.query(INSERT_ACCOUNTS_STATEMENT, [
    bankId,
    known.map(({ kind }) => kind),
    known.map(({ number }) => number),
  ]);
  await client.query(MARK_ACCOUNTS_CHECKED_STATEMENT, [bankId]);
};

export const retireBanks = async (bankIds: string[], client: ClientBase) => {
  await client.query(RETIRE_BANKS_STATEMENT, [bankIds]);
};
