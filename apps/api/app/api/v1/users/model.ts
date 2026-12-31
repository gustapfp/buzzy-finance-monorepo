import { DB, DB_POOL } from "infra/database/database";
import { assertUsernameIsFree, passwordLengthIsValid, usernameIsValid } from "./helpers";
import { routeNotFound } from "../utils";
import { USERNAME_UNIQUE_CONSTRAINT } from "infra/database/consts";
import { uniqueViolationOf } from "infra/database/uniqueViolation";
import { logger } from "api/utils/logger";
import { activationLink, libraryStatusCode } from "api/utils/auth";
import { NotFoundError } from "infra/errors/NotFoundError";
import { ValidationError } from "infra/errors/ValidationError";
import { InternalServerError } from "infra/errors/InternalServerError";
import { BaseError } from "infra/errors/BaseError";
import {
  GoogleAttachOutcome,
  User,
  UserConfirmUsernameRequestBody,
  UserConfirmUsernameResponseBody,
  UserCreateRequestBody,
  UserGetByUsernameResponseBody,
  UserUpdateRequestBody,
  UserUpdateSession,
} from "./types";
import { getAuth } from "api/utils/auth";
import {
  UPDATE_USER_STATEMENT,
  UPDATE_ACCOUNT_PASSWORD_STATEMENT,
  DELETE_OTHER_SESSIONS_STATEMENT,
  GET_USER_BY_USERNAME_STATEMENT,
  GET_USER_BY_EMAIL_STATEMENT,
  GET_USER_BY_ID_STATEMENT,
  ADD_USER_PERMISSION_STATEMENT,
  REMOVE_USER_PERMISSION_STATEMENT,
  SET_USER_PERMISSIONS_STATEMENT,
  GET_GOOGLE_ACCOUNT_BY_USER_ID_STATEMENT,
  DELETE_CREDENTIAL_ACCOUNT_STATEMENT,
  TAKE_OVER_UNACTIVATED_USER_STATEMENT,
  GRANT_PERMISSIONS_IF_EMPTY_STATEMENT,
  GET_OTHER_USER_WITH_USERNAME_STATEMENT,
  CONFIRM_USERNAME_STATEMENT,
  LOCK_USER_BY_EMAIL_STATEMENT,
  GET_ANY_ACCOUNT_BY_USER_ID_STATEMENT,
  COMPLETE_INVITATION_STATEMENT,
  INSERT_CREDENTIAL_ACCOUNT_STATEMENT,
} from "./consts";
import { PERMISSIONS, Permission, isValidPermission } from "infra/auth/authorization";
import { SIGNED_IN_PERMISSIONS } from "infra/auth/consts";
import { ConflictError } from "infra/errors/ConflictError";
import { PermissionError } from "infra/errors/PermissionError";
import { ForbiddenError } from "infra/errors/ForbiddenError";
import { UnauthorizedError } from "infra/errors/UnauthorizedError";

const notInvited = () =>
  new ForbiddenError(null, "This email has not been invited.", "Ask for an invitation and try again.");

// Holds the row's lock while it checks and writes, so a second sign-up for the same invitation waits and then
// sees the first one's account. A row is completed only while it is a pending invitation: no account of any
// provider and an unverified email.
const completeInvitation = async (email: unknown, username: unknown, password: string): Promise<User> => {
  const client = await DB_POOL.connect();
  try {
    await client.query("BEGIN");
    const locked = typeof email === "string" ? await client.query(LOCK_USER_BY_EMAIL_STATEMENT, [email]) : undefined;
    const user: User | undefined = locked?.rows[0];
    if (!user) {
      throw notInvited();
    }
    const account = await client.query(GET_ANY_ACCOUNT_BY_USER_ID_STATEMENT, [user.id]);
    const pending = !user.email_verified && account.rows.length === 0;
    const fields = pending ? [] : ["email"];
    if (!usernameIsValid(username)) {
      fields.push("username");
    } else {
      const holder = pending
        ? await client.query(GET_OTHER_USER_WITH_USERNAME_STATEMENT, [username, user.id])
        : await client.query(GET_USER_BY_USERNAME_STATEMENT, [username]);
      if (holder.rows.length > 0) {
        fields.push("username");
      }
    }
    if (fields.length > 0) {
      throw new ValidationError(null, fields);
    }
    const { hashPassword } = await import("better-auth/crypto");
    const hash = await hashPassword(password);
    const completed = await client.query(COMPLETE_INVITATION_STATEMENT, [user.id, username]);
    await client.query(INSERT_CREDENTIAL_ACCOUNT_STATEMENT, [user.id, user.id, hash]);
    await client.query("COMMIT");
    return completed.rows[0];
  } catch (err) {
    await client.query("ROLLBACK");
    const constraint = uniqueViolationOf(err);
    if (constraint === USERNAME_UNIQUE_CONSTRAINT) {
      throw new ValidationError(err, ["username"]);
    }
    if (constraint !== undefined) {
      throw new ValidationError(err, ["email"]);
    }
    throw err;
  } finally {
    client.release();
  }
};

// Sent after the commit: the hook in api/utils/auth.ts sends only to a row whose credential account it can see.
// The library's own resend is not used, because it pads every answer to at least 500 ms.
const sendActivationEmail = async (user: User) => {
  const auth = await getAuth();
  const { createEmailVerificationToken } = await import("better-auth/api");
  const { secret } = await auth.$context;
  const token = await createEmailVerificationToken(
    secret,
    user.email,
    undefined,
    auth.options.emailVerification.expiresIn,
  );
  await auth.options.emailVerification.sendVerificationEmail({
    user: {
      id: user.id,
      email: user.email,
      name: user.username,
      emailVerified: user.email_verified,
      image: null,
      createdAt: user.created_at,
      updatedAt: user.updated_at,
    },
    url: activationLink(token),
    token,
  });
};

const createUser = async (body: UserCreateRequestBody | undefined) => {
  try {
    if (process.env.NODE_ENV !== "local") {
      throw routeNotFound();
    }
    const password = body?.password;
    if (typeof password !== "string") {
      throw new ValidationError(null, ["password"]);
    }
    passwordLengthIsValid(password);
    const user = await completeInvitation(body?.email, body?.username, password);
    await sendActivationEmail(user);
    return {
      username: user.username,
      created_at: user.created_at.toISOString(),
      updated_at: user.updated_at.toISOString(),
    };
  } catch (err) {
    logger.error({ err, statusCode: libraryStatusCode(err) }, "Error creating user");
    if (err instanceof BaseError) {
      throw err;
    }
    throw new InternalServerError(err);
  }
};

const updateUser = async (
  userUpdates: UserUpdateRequestBody | undefined,
  pathUsername: string,
  session: UserUpdateSession,
) => {
  try {
    const currentUser = await findSessionUser(session.userId);
    if (currentUser.username.toLowerCase() !== pathUsername.toLowerCase()) {
      throw new ForbiddenError(
        null,
        "You can only change your own account.",
        "Use the username of the account you are logged in with.",
      );
    }
    if (userUpdates === undefined) {
      throw new ValidationError(null, ["body"]);
    }
    if (Object.hasOwn(userUpdates, "email")) {
      throw new ValidationError(null, ["email"]);
    }
    if (userUpdates.password !== undefined) {
      passwordLengthIsValid(userUpdates.password);
    }
    await assertUsernameIsFree(userUpdates.username);
    const nextUsername = userUpdates.username ?? currentUser.username;
    const result = await DB.query(UPDATE_USER_STATEMENT, [currentUser.id, nextUsername]);
    const updatedUser = result.rows[0];
    if (userUpdates.password) {
      const { hashPassword } = await import("better-auth/crypto");
      const hash = await hashPassword(userUpdates.password);
      await DB.query(UPDATE_ACCOUNT_PASSWORD_STATEMENT, [currentUser.id, hash]);
      await DB.query(DELETE_OTHER_SESSIONS_STATEMENT, [currentUser.id, session.sessionToken]);
    }
    return {
      username: updatedUser.username,
      email: updatedUser.email,
      updated_at: updatedUser.updated_at.toISOString(),
    };
  } catch (err) {
    logger.error(err, "Error updating user");
    throw err;
  }
};

const findSessionUser = async (userId: string): Promise<User> => {
  try {
    return await findOneById(userId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      throw new UnauthorizedError(err);
    }
    throw err;
  }
};

const findOneByEmailOrUsername = async (username: string): Promise<User> => {
  const result = await DB.query(GET_USER_BY_USERNAME_STATEMENT, [username]);
  if (result.rows.length === 0) {
    throw new NotFoundError(null, "User not found", "Check the username and try again.");
  }
  return result.rows[0];
};

const findOneByUsername = async (username: string): Promise<UserGetByUsernameResponseBody> => {
  try {
    const user = await findOneByEmailOrUsername(username);
    return {
      username: user.username,
      email: user.email,
      permission: user.permission,
      created_at: user.created_at.toISOString(),
      updated_at: user.updated_at.toISOString(),
    };
  } catch (err) {
    logger.error(err, "Error getting user by username");
    throw err;
  }
};

const findOneByEmail = async (email: string): Promise<User> => {
  try {
    const result = await DB.query(GET_USER_BY_EMAIL_STATEMENT, [email]);
    if (result.rows.length === 0) {
      throw new NotFoundError(null, "User not found", "Check the email and try again.");
    }
    const user: User = result.rows[0];
    return user;
  } catch (err) {
    logger.error(err, "Error getting user by username");
    throw err;
  }
};

const findOneById = async (id: string): Promise<User> => {
  try {
    const result = await DB.query(GET_USER_BY_ID_STATEMENT, [id]);
    if (result.rows.length === 0) {
      throw new NotFoundError(null, "User not found", "Check the id and try again.");
    }
    const user: User = result.rows[0];
    return user;
  } catch (err) {
    logger.error(err, "Error getting user by id");
    throw err;
  }
};

// What a person reads when a route refuses them. A permission that a route asks for needs its sentence here.
const REFUSAL_SENTENCES = {
  [PERMISSIONS.CREATE_OWN_PLUGGY_CONNECTION]: "Sua conta não tem permissão para conectar bancos",
};

const requirePermission = async (userId: string, permission: keyof typeof REFUSAL_SENTENCES): Promise<void> => {
  const user = await findSessionUser(userId);
  if (!user.permission.includes(permission)) {
    throw new ForbiddenError(null, REFUSAL_SENTENCES[permission], "Peça acesso a quem convidou você");
  }
};

const addUserPermission = async (username: string, permission: Permission): Promise<User | null> => {
  try {
    if (!isValidPermission(permission)) {
      throw new PermissionError(null, permission);
    }
    const result = await DB.query(ADD_USER_PERMISSION_STATEMENT, [username, permission]);
    if (result.rows.length === 0) {
      await findOneByUsername(username);
      return null;
    }
    return result.rows[0];
  } catch (err) {
    logger.error(err, "Error adding permission to user");
    throw err;
  }
};

const removeUserPermission = async (username: string, permission: Permission): Promise<User | null> => {
  try {
    if (!isValidPermission(permission)) {
      throw new PermissionError(null, permission);
    }
    const result = await DB.query(REMOVE_USER_PERMISSION_STATEMENT, [username, permission]);
    if (result.rows.length === 0) {
      await findOneByUsername(username);
      return null;
    }
    return result.rows[0];
  } catch (err) {
    logger.error(err, "Error removing permission from user");
    throw err;
  }
};

const setUserPermissions = async (username: string, permissions: Permission[]): Promise<User | null> => {
  try {
    const invalidPermission = permissions.find((permission) => !isValidPermission(permission));
    if (invalidPermission) {
      throw new PermissionError(null, invalidPermission);
    }
    const result = await DB.query(SET_USER_PERMISSIONS_STATEMENT, [username, permissions]);
    if (result.rows.length === 0) {
      await findOneByUsername(username);
      return null;
    }
    return result.rows[0];
  } catch (err) {
    logger.error(err, "Error setting user permissions");
    throw err;
  }
};

const takeOverUnactivatedUser = async (userId: string) => {
  const client = await DB_POOL.connect();
  try {
    await client.query("BEGIN");
    await client.query(DELETE_CREDENTIAL_ACCOUNT_STATEMENT, [userId]);
    await client.query(TAKE_OVER_UNACTIVATED_USER_STATEMENT, [userId, SIGNED_IN_PERMISSIONS]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
};

const prepareGoogleAttach = async (userId: string, googleAccountId: string): Promise<GoogleAttachOutcome> => {
  try {
    const googleAccount = await DB.query(GET_GOOGLE_ACCOUNT_BY_USER_ID_STATEMENT, [userId]);
    const heldAccountId: string | undefined = googleAccount.rows[0]?.account_id;
    if (heldAccountId !== undefined && heldAccountId !== googleAccountId) {
      return "account_conflict";
    }
    const result = await DB.query(GET_USER_BY_ID_STATEMENT, [userId]);
    const user: User | undefined = result.rows[0];
    if (!user) {
      return "ready";
    }
    if (!user.email_verified) {
      await takeOverUnactivatedUser(userId);
      return "ready";
    }
    await DB.query(GRANT_PERMISSIONS_IF_EMPTY_STATEMENT, [userId, SIGNED_IN_PERMISSIONS]);
    return "ready";
  } catch (err) {
    logger.error(err, "Error preparing a Google attach");
    throw err;
  }
};

const usernameAlreadyConfirmed = (cause: unknown) =>
  new ConflictError(
    cause,
    "The username is already confirmed.",
    "Change a confirmed username from the profile instead.",
  );

const confirmUsername = async (
  userId: string,
  body: UserConfirmUsernameRequestBody | undefined,
): Promise<UserConfirmUsernameResponseBody> => {
  try {
    const username = body?.username;
    if (!usernameIsValid(username)) {
      throw new ValidationError(null, ["username"]);
    }
    const currentUser = await findSessionUser(userId);
    if (currentUser.username_confirmed_at !== null) {
      throw usernameAlreadyConfirmed(null);
    }
    const otherUser = await DB.query(GET_OTHER_USER_WITH_USERNAME_STATEMENT, [username, userId]);
    if (otherUser.rows.length > 0) {
      throw new ValidationError(null, ["username"]);
    }
    let result;
    try {
      result = await DB.query(CONFIRM_USERNAME_STATEMENT, [userId, username]);
    } catch (err) {
      if (uniqueViolationOf(err) !== undefined) {
        throw new ValidationError(err, ["username"]);
      }
      throw err;
    }
    const updatedUser: User | undefined = result.rows[0];
    if (!updatedUser) {
      throw usernameAlreadyConfirmed(null);
    }
    return {
      username: updatedUser.username,
      email: updatedUser.email,
      permission: updatedUser.permission,
      username_confirmed_at: updatedUser.username_confirmed_at?.toISOString() ?? null,
      updated_at: updatedUser.updated_at.toISOString(),
    };
  } catch (err) {
    logger.error(err, "Error confirming username");
    throw err;
  }
};

export const userModel = {
  prepareGoogleAttach,
  confirmUsername,
  createUser,
  updateUser,
  findOneByUsername,
  findOneByEmail,
  findOneById,
  requirePermission,
  addUserPermission,
  removeUserPermission,
  setUserPermissions,
};

export default userModel;
