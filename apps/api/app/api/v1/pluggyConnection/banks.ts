import type { ClientBase } from "pg";
import { DB } from "infra/database/database";
import { inTransaction } from "infra/database/transaction";
import { NotFoundError } from "infra/errors/NotFoundError";
import {
  PluggyBankRepeatedError,
  PluggyConnectionChangedError,
  PluggyCredentialsRefusedError,
  PluggyItemUnknownError,
  PluggyNotConnectedError,
  PluggyUnreachableError,
} from "infra/errors/PluggyConnectionErrors";
import { pluggyGateway } from "infra/pluggy/pluggyGateway";
import type { PluggySession } from "infra/pluggy/session";
import type { ItemReason, PluggyAccount } from "infra/pluggy/types";
import { isUuid } from "infra/utils";
import notificationModel from "../notifications/model";
import { banksOf, writeBank } from "./bankRows";
import { isSameBank, isStoredHealthy } from "./compareBanks";
import {
  GET_REMOVAL_OF_ITEM_STATEMENT,
  LIST_BANKS_STATEMENT,
  LOCK_UNCHANGED_CONNECTION_STATEMENT,
  MARK_BANK_NEEDS_ATTENTION_STATEMENT,
  MARK_SECRET_EXPIRED_STATEMENT,
  REMOVE_BANK_STATEMENT,
} from "./consts";
import { authenticateConnection, findConnection } from "./credentials";
import { itemIdFrom } from "./helpers";
import { settleAccounts } from "./settleAccounts";
import type {
  AddAttempt,
  AddedBank,
  Bank,
  BankAddRequestBody,
  BankResponseBody,
  BankToAdd,
  ComparedBank,
  PluggyConnection,
  ReadableItem,
  StoredBank,
} from "./types";

const toResponseBody = (bank: Bank): BankResponseBody => ({
  id: bank.id,
  pluggy_item_id: bank.pluggy_item_id,
  attention_reason: bank.attention_reason,
  consent_expires_at: bank.consent_expires_at?.toISOString() ?? null,
});

export const listBanks = async (userId: string): Promise<BankResponseBody[]> => {
  const result = await DB.query(LIST_BANKS_STATEMENT, [userId]);
  return result.rows.map(toResponseBody);
};

// What the person did while the request waited on Pluggy stands: the lock is given only to the connection as it was.
const lockUnchanged = async ({ id, revision }: PluggyConnection, client: ClientBase) => {
  const locked = await client.query(LOCK_UNCHANGED_CONNECTION_STATEMENT, [id, revision]);
  if (locked.rows.length === 0) {
    throw new PluggyConnectionChangedError();
  }
};

const markSecretExpired = async (userId: string, connection: PluggyConnection) =>
  await inTransaction(async (client) => {
    await lockUnchanged(connection, client);
    await client.query(MARK_SECRET_EXPIRED_STATEMENT, [connection.id]);
    await notificationModel.notify(
      {
        userId,
        kind: "connection_attention",
        subject: `${connection.id}:secret_expired`,
        data: { reason: "secret_expired" },
      },
      client,
    );
  });

const openSession = async (userId: string, connection: PluggyConnection): Promise<PluggySession> => {
  const result = await authenticateConnection(userId);
  if (result.outcome === "healthy") {
    return result.session;
  }
  if (result.outcome === "not_connected") {
    throw new PluggyNotConnectedError();
  }
  if (result.outcome === "no_answer") {
    throw new PluggyUnreachableError();
  }
  // One refusal does not blame the person: only an expired secret is stored.
  if (result.reason === "secret_expired") {
    await markSecretExpired(userId, connection);
  }
  throw new PluggyCredentialsRefusedError();
};

const readItem = async (session: PluggySession, itemId: string): Promise<ReadableItem> => {
  const item = await pluggyGateway.readItem(session, itemId);
  if (item.outcome === "no_answer") {
    throw new PluggyUnreachableError();
  }
  if (item.outcome === "person_must_act" && item.reason === "item_unknown") {
    throw new PluggyItemUnknownError(itemId);
  }
  return item;
};

const readAccounts = async (session: PluggySession, itemId: string): Promise<PluggyAccount[]> => {
  const result = await pluggyGateway.readAccounts(session, itemId);
  if (result.outcome === "no_answer") {
    throw new PluggyUnreachableError();
  }
  if (result.outcome === "person_must_act") {
    throw new PluggyItemUnknownError(itemId);
  }
  return result.accounts;
};

const matchesOf = (banks: StoredBank[], itemId: string, accounts: PluggyAccount[]) =>
  banks.filter((bank) => bank.pluggy_item_id !== itemId && isSameBank(accounts, bank.accounts));

const notifyAttention = async (userId: string, bankId: string, reason: ItemReason, client: ClientBase) =>
  await notificationModel.notify(
    { userId, kind: "bank_attention", subject: `${bankId}:${reason}`, data: { reason } },
    client,
  );

// A bank stored as Healthy that Pluggy has just refused gets its reason and its notification.
const noteFreshHealth = async (
  { userId, others }: BankToAdd,
  matches: StoredBank[],
  client: ClientBase,
): Promise<ComparedBank[]> => {
  const comparedWith: ComparedBank[] = [];
  for (const match of matches) {
    const fresh = others.get(match.pluggy_item_id);
    if (!fresh) {
      continue;
    }
    comparedWith.push({ itemId: match.id, outcome: fresh.outcome });
    if (fresh.outcome === "person_must_act" && isStoredHealthy(match)) {
      await client.query(MARK_BANK_NEEDS_ATTENTION_STATEMENT, [match.id, fresh.reason]);
      await notifyAttention(userId, match.id, fresh.reason, client);
    }
  }
  return comparedWith;
};

// Saves the bank, or answers what Pluggy still has to be asked before it can: a transaction never waits on Pluggy.
const tryToAdd = async (toAdd: BankToAdd, client: ClientBase): Promise<AddAttempt> => {
  const { userId, connection, itemId, item, removedAtStart, accounts, others } = toAdd;
  await lockUnchanged(connection, client);
  const banks = await banksOf(connection.id, client);
  const known = banks.find((bank) => bank.pluggy_item_id === itemId);
  if (known?.removed_at && known.removed_at.getTime() !== removedAtStart?.getTime()) {
    throw new PluggyConnectionChangedError();
  }
  const isLive = known !== undefined && known.removed_at === null;
  const mustCompare = item.outcome === "healthy" && !(isLive && known.accounts_checked_at !== null);
  if (mustCompare && accounts === undefined) {
    return { state: "needs_accounts" };
  }
  const matches = mustCompare && accounts ? matchesOf(banks, itemId, accounts) : [];
  const unread = matches.filter((bank) => isStoredHealthy(bank) && !others.has(bank.pluggy_item_id));
  if (unread.length > 0) {
    return { state: "needs_items", itemIds: unread.map((bank) => bank.pluggy_item_id) };
  }

  const bank = await writeBank({ id: known?.id, connectionId: connection.id, pluggyItemId: itemId, item }, client);
  if (item.outcome === "person_must_act") {
    await notifyAttention(userId, bank.id, item.reason, client);
  }
  if (!mustCompare || accounts === undefined) {
    return { state: "added", bank: toResponseBody(bank), isNew: !isLive };
  }

  const comparedWith = await noteFreshHealth(toAdd, matches, client);
  const { answer, id } = await settleAccounts({ itemId: bank.id, accounts, comparedWith }, client);
  if (answer === "unreadable") {
    throw new PluggyUnreachableError();
  }
  if (answer === "repeated") {
    // Only a bank that was already listed leaves a trace: it is Removed now. A new or removed one stays as it was.
    if (!isLive) {
      throw new PluggyBankRepeatedError();
    }
    return { state: "repeated" };
  }
  return { state: "added", bank: toResponseBody({ ...bank, id }), isNew: !isLive };
};

export const addBank = async (userId: string, body: BankAddRequestBody | undefined): Promise<AddedBank> => {
  const itemId = itemIdFrom(body);
  const connection = await findConnection(userId);
  if (!connection) {
    throw new PluggyNotConnectedError();
  }
  const atStart = await DB.query(GET_REMOVAL_OF_ITEM_STATEMENT, [connection.id, itemId]);
  const removedAtStart: Bank["removed_at"] | undefined = atStart.rows[0]?.removed_at;
  const session = await openSession(userId, connection);
  const item = await readItem(session, itemId);
  const toAdd: BankToAdd = { userId, connection, itemId, item, removedAtStart, others: new Map() };
  for (;;) {
    const attempt = await inTransaction((client) => tryToAdd(toAdd, client));
    if (attempt.state === "added") {
      return attempt;
    }
    if (attempt.state === "repeated") {
      throw new PluggyBankRepeatedError();
    }
    if (attempt.state === "needs_accounts") {
      toAdd.accounts = await readAccounts(session, itemId);
    } else {
      await Promise.all(
        attempt.itemIds.map(async (other) => {
          toAdd.others.set(other, await pluggyGateway.readItem(session, other));
        }),
      );
    }
  }
};

export const removeBank = async (userId: string, id: string): Promise<void> => {
  const removed = isUuid(id) ? await DB.query(REMOVE_BANK_STATEMENT, [id, userId]) : undefined;
  if (!removed?.rows[0]) {
    throw new NotFoundError(null, "Não encontramos esse banco", "Atualize a lista de bancos");
  }
};
