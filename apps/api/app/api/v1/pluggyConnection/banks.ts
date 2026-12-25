import type { ClientBase } from "pg";
import { DB } from "infra/database/database";
import {
  PluggyConnectionChangedError,
  PluggyCredentialsRefusedError,
  PluggyItemUnknownError,
  PluggyNotConnectedError,
  PluggyUnreachableError,
} from "infra/errors/PluggyConnectionErrors";
import { pluggyGateway } from "infra/pluggy/pluggyGateway";
import type { PluggySession } from "infra/pluggy/session";
import type { ItemReason } from "infra/pluggy/types";
import notificationModel from "../notifications/model";
import {
  GET_BANK_BY_ITEM_ID_STATEMENT,
  INSERT_BANK_STATEMENT,
  LIST_BANKS_STATEMENT,
  LOCK_UNCHANGED_CONNECTION_STATEMENT,
  MARK_SECRET_EXPIRED_STATEMENT,
  UPDATE_BANK_STATEMENT,
} from "./consts";
import { authenticateConnection, findConnection } from "./credentials";
import { itemIdFrom } from "./helpers";
import type {
  AddedBank,
  Bank,
  BankAddRequestBody,
  BankResponseBody,
  BankToWrite,
  PluggyConnection,
  ReadableItem,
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
  await DB.transaction(async (client) => {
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

// The one place that writes a bank being added, added again, replaced or restored.
const writeBank = async (bank: BankToWrite, client: ClientBase): Promise<Bank> => {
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

const notifyAttention = async (userId: string, bankId: string, reason: ItemReason, client: ClientBase) =>
  await notificationModel.notify(
    { userId, kind: "bank_attention", subject: `${bankId}:${reason}`, data: { reason } },
    client,
  );

export const addBank = async (userId: string, body: BankAddRequestBody | undefined): Promise<AddedBank> => {
  const itemId = itemIdFrom(body);
  const connection = await findConnection(userId);
  if (!connection) {
    throw new PluggyNotConnectedError();
  }
  const session = await openSession(userId, connection);
  const item = await readItem(session, itemId);
  return await DB.transaction(async (client) => {
    await lockUnchanged(connection, client);
    const found = await client.query(GET_BANK_BY_ITEM_ID_STATEMENT, [connection.id, itemId]);
    const known: Bank | undefined = found.rows[0];
    const bank = await writeBank({ id: known?.id, connectionId: connection.id, pluggyItemId: itemId, item }, client);
    if (item.outcome === "person_must_act") {
      await notifyAttention(userId, bank.id, item.reason, client);
    }
    return { bank: toResponseBody(bank), isNew: !known || known.removed_at !== null };
  });
};
