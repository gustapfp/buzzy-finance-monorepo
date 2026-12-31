import { InvalidFieldsError } from "infra/errors/InvalidFieldsError";
import type { PluggyCredentials } from "infra/pluggy/types";
import { asRecord, isUuid } from "infra/utils";
import { CLIENT_SECRET_MAX_LENGTH } from "./consts";
import type { BankAddRequestBody, PluggyConnectionSaveRequestBody } from "./types";

export const credentialsFrom = (body: PluggyConnectionSaveRequestBody | undefined): PluggyCredentials => {
  const { client_id: clientId, client_secret: sent } = asRecord(body);
  const clientSecret = typeof sent === "string" ? sent.trim() : "";
  const secretIsValid = clientSecret.length >= 1 && clientSecret.length <= CLIENT_SECRET_MAX_LENGTH;
  if (isUuid(clientId) && secretIsValid) {
    return { clientId, clientSecret };
  }
  throw new InvalidFieldsError(null, [
    ...(isUuid(clientId) ? [] : ["client_id"]),
    ...(secretIsValid ? [] : ["client_secret"]),
  ]);
};

export const itemIdFrom = (body: BankAddRequestBody | undefined): string => {
  const { item_id: itemId } = asRecord(body);
  if (!isUuid(itemId)) {
    throw new InvalidFieldsError(null, ["item_id"]);
  }
  return itemId.toLowerCase();
};
