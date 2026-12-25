import { logger } from "api/utils/logger";
import { decryptSecret, encryptSecret } from "infra/custody/secretCustody";
import { DB } from "infra/database/database";
import {
  PluggyConnectionChangedError,
  PluggyCredentialsRefusedError,
  PluggyUnreachableError,
} from "infra/errors/PluggyConnectionErrors";
import { pluggyGateway } from "infra/pluggy/pluggyGateway";
import {
  DELETE_UNUSED_CONNECTION_STATEMENT,
  DISCONNECT_STATEMENT,
  GET_CONNECTION_STATEMENT,
  SAVE_CREDENTIALS_STATEMENT,
  START_SAVE_STATEMENT,
} from "./consts";
import { credentialsFrom } from "./helpers";
import type { AuthenticateConnectionResult, PluggyConnection, PluggyConnectionSaveRequestBody } from "./types";

export const findConnection = async (userId: string): Promise<PluggyConnection | undefined> => {
  const result = await DB.query(GET_CONNECTION_STATEMENT, [userId]);
  return result.rows[0];
};

export const saveCredentials = async (userId: string, body: PluggyConnectionSaveRequestBody | undefined) => {
  const credentials = credentialsFrom(body);
  const started = await DB.query(START_SAVE_STATEMENT, [userId]);
  const { id, revision }: Pick<PluggyConnection, "id" | "revision"> = started.rows[0];
  const { outcome } = await pluggyGateway.authenticate(credentials);
  if (outcome !== "healthy") {
    await DB.query(DELETE_UNUSED_CONNECTION_STATEMENT, [id]);
    throw outcome === "person_must_act" ? new PluggyCredentialsRefusedError() : new PluggyUnreachableError();
  }
  const secret = encryptSecret(credentials.clientSecret, userId);
  const saved = await DB.query(SAVE_CREDENTIALS_STATEMENT, [id, revision, credentials.clientId, secret]);
  if (saved.rows.length === 0) {
    throw new PluggyConnectionChangedError();
  }
};

export const authenticateConnection = async (userId: string): Promise<AuthenticateConnectionResult> => {
  const connection = await findConnection(userId);
  if (!connection?.client_id || !connection.client_secret) {
    return { outcome: "not_connected" };
  }
  const clientSecret = decryptSecret(connection.client_secret, userId);
  if (clientSecret === null) {
    logger.error({ connection_id: connection.id }, "A stored client secret could not be decrypted");
    return { outcome: "no_answer" };
  }
  return await pluggyGateway.authenticate({ clientId: connection.client_id, clientSecret });
};

export const disconnect = async (userId: string): Promise<void> => {
  await DB.query(DISCONNECT_STATEMENT, [userId]);
};
