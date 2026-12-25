import { addBank, listBanks, removeBank } from "./banks";
import { authenticateConnection, disconnect, findConnection, saveCredentials } from "./credentials";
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

export const pluggyConnectionModel = {
  getConnection,
  saveCredentials,
  authenticateConnection,
  disconnect,
  addBank,
  removeBank,
  settleAccounts,
};

export default pluggyConnectionModel;
