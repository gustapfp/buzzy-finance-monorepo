import { DB } from "infra/database/database";
import { ValidationError } from "infra/errors/ValidationError";
import { ServiceUnavailableError } from "infra/errors/ServiceUnavailable";
import { logger } from "api/utils/logger";
import { generateUsername } from "../users/helpers";
import { INSERT_PENDING_INVITATION_STATEMENT, UNIQUE_VIOLATION, USERNAME_UNIQUE_CONSTRAINT } from "./consts";
import { emailIsValid } from "./helpers";
import type { InvitationCreateRequestBody, InvitationCreateResponseBody } from "./types";

const uniqueViolationOf = (err: unknown): string | undefined => {
  const pgError = err instanceof ServiceUnavailableError ? err.cause : err;
  if (typeof pgError !== "object" || pgError === null || !("code" in pgError) || pgError.code !== UNIQUE_VIOLATION) {
    return undefined;
  }
  return "constraint" in pgError && typeof pgError.constraint === "string" ? pgError.constraint : "";
};

const insertPendingInvitation = async (email: string): Promise<InvitationCreateResponseBody> => {
  const username = await generateUsername(email);
  try {
    const result = await DB.query(INSERT_PENDING_INVITATION_STATEMENT, [username, email]);
    const invitation: InvitationCreateResponseBody = result.rows[0];
    return { username: invitation.username, email: invitation.email };
  } catch (err) {
    const constraint = uniqueViolationOf(err);
    if (constraint === USERNAME_UNIQUE_CONSTRAINT) {
      return insertPendingInvitation(email);
    }
    if (constraint !== undefined) {
      throw new ValidationError(err, ["email"]);
    }
    throw err;
  }
};

const inviteUser = async (body: InvitationCreateRequestBody | undefined): Promise<InvitationCreateResponseBody> => {
  try {
    const email = body?.email;
    if (!emailIsValid(email)) {
      throw new ValidationError(null, ["email"]);
    }
    return await insertPendingInvitation(email.toLowerCase());
  } catch (err) {
    logger.error(err, "Error inviting user");
    throw err;
  }
};

export const invitationModel = { inviteUser };

export default invitationModel;
