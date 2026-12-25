import type { ClientBase } from "pg";
import { addBank, listBanks, removeBank } from "./banks";
import { authenticateConnection, disconnect, findConnection, saveCredentials } from "./credentials";
import { DELETE_CONNECTION_OF_USER_STATEMENT } from "./consts";
import { settleAccounts } from "./settleAccounts";
import type { PluggyConnectionResponseBody } from "./types";

const getConnection = async (userId: string): Promise<PluggyConnectionResponseBody> => {
  const connection = await findConnection(userId);
  return {
    client_id: connection?.client_id ?? null,
    attention_reason: connection?.attention_reason ?? null,
    items: await listBanks(userId),
  };
};

// The banks and their accounts go with the connection, by ON DELETE CASCADE.
const deleteAllOfUser = async (userId: string, client: ClientBase): Promise<void> => {
  await client.query(DELETE_CONNECTION_OF_USER_STATEMENT, [userId]);
};

export const pluggyConnectionModel = {
  getConnection,
  saveCredentials,
  authenticateConnection,
  disconnect,
  addBank,
  removeBank,
  settleAccounts,
  deleteAllOfUser,
};

export default pluggyConnectionModel;
