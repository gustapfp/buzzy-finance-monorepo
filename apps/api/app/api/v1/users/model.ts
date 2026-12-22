import { DB, DB_POOL } from "infra/database/database";
import { newUserIsValid, passwordLengthIsValid, takenFields, usernameIsValid } from "./helpers";
import { logger } from "api/utils/logger";
import { libraryStatusCode } from "api/utils/auth";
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
} from "./consts";
import { PERMISSIONS, Permission, isValidPermission } from "infra/auth/authorization";
import { ConflictError } from "infra/errors/ConflictError";
import { PermissionError } from "infra/errors/PermissionError";
import { ForbiddenError } from "infra/errors/ForbiddenError";
import { UnauthorizedError } from "infra/errors/UnauthorizedError";

const createUser = async (user: UserCreateRequestBody) => {
  try {
    passwordLengthIsValid(user.password);
    await newUserIsValid({ email: user.email, username: user.username });
    const auth = await getAuth();
    const created = await auth.api.signUpEmail({
      body: {
        name: user.username,
        email: user.email,
        password: user.password,
      },
    });
    const stored = await findOneByEmail(user.email);
    if (created.user.id !== stored.id) {
      throw new ValidationError(null, ["email"]);
    }
    return {
      username: stored.username,
      created_at: stored.created_at.toISOString(),
      updated_at: stored.updated_at.toISOString(),
    };
  } catch (err) {
    logger.error({ err, statusCode: libraryStatusCode(err) }, "Error creating user");
    if (err instanceof ValidationError || err instanceof NotFoundError) {
      throw err;
    }
    const fields = await takenFields(user.email, user.username);
    if (fields.length > 0) {
      throw new ValidationError(err, fields);
    }
    if (err instanceof BaseError) {
      throw err;
    }
    throw new InternalServerError(err);
  }
};

const updateUser = async (userUpdates: UserUpdateRequestBody, pathUsername: string, session: UserUpdateSession) => {
  try {
    const currentUser = await findSessionUser(session.userId);
    if (currentUser.username.toLowerCase() !== pathUsername.toLowerCase()) {
      throw new ForbiddenError(
        null,
        "You can only change your own account.",
        "Use the username of the account you are logged in with.",
      );
    }
    if (Object.hasOwn(userUpdates, "email")) {
      throw new ValidationError(null, ["email"]);
    }
    if (userUpdates.password !== undefined) {
      passwordLengthIsValid(userUpdates.password);
    }
    await newUserIsValid({ username: userUpdates.username });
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

const SIGNED_IN_PERMISSIONS: Permission[] = [PERMISSIONS.CREATE_OWN_SESSION];
const UNIQUE_VIOLATION = "23505";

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

const grantSignedInPermissions = async (userId: string) => {
  try {
    await DB.query(GRANT_PERMISSIONS_IF_EMPTY_STATEMENT, [userId, SIGNED_IN_PERMISSIONS]);
  } catch (err) {
    logger.error(err, "Error granting permissions to a Google user");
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
      if (typeof err === "object" && err !== null && "code" in err && err.code === UNIQUE_VIOLATION) {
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
  grantSignedInPermissions,
  confirmUsername,
  createUser,
  updateUser,
  findOneByUsername,
  findOneByEmail,
  findOneById,
  addUserPermission,
  removeUserPermission,
  setUserPermissions,
};

export default userModel;
