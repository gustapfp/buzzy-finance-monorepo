import { authenticateConnection, findConnection, saveCredentials } from "./credentials";
import type { PluggyConnectionResponseBody } from "./types";

const getConnection = async (userId: string): Promise<PluggyConnectionResponseBody> => {
  const connection = await findConnection(userId);
  return {
    client_id: connection?.client_id ?? null,
    attention_reason: connection?.attention_reason ?? null,
    items: [],
  };
};

export const pluggyConnectionModel = {
  getConnection,
  saveCredentials,
  authenticateConnection,
};

export default pluggyConnectionModel;
