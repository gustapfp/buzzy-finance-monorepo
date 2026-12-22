import type { Request, Response } from "express";
import { Permission } from "infra/auth/authorization";

export interface User {
  id: string;
  username: string;
  email: string;
  permission: Permission[];
  email_verified: boolean;
  username_confirmed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}
// ------ SCHEMAS ------
export type UserGetByUsernameQueryParam = {
  username: string;
};

export type UserGetByUsernameRequest = Request<UserGetByUsernameQueryParam>;

export interface UserGetByUsernameResponseBody {
  username: string;
  email: string;
  permission: Permission[];
  created_at: string;
  updated_at: string;
}
export type UserGetByUsernameResponse = Response<UserGetByUsernameResponseBody>;

// --- POST ---
export interface UserCreateRequestBody {
  username?: unknown;
  email?: unknown;
  password?: unknown;
}
export type UserCreateRequest = Request<Record<string, never>, unknown, UserCreateRequestBody | undefined>;

interface UserCreateResponseBody {
  username: string;
  created_at: string;
  updated_at: string;
}
export type UserCreateResponse = Response<UserCreateResponseBody>;

// --- PATCH ---

export type UserUpdateParams = {
  username: string;
};

export type UserUpdateRequestBody = {
  username?: string;
  password?: string;
};

export type UserUniqueFields = {
  email?: string;
  username?: string;
};

export type UserUpdateRequest = Request<UserUpdateParams, unknown, UserUpdateRequestBody>;

export type UserUpdateSession = {
  userId: string;
  sessionToken: string;
};

export interface UserUpdateResponseBody {
  username: string;
  email: string;
  updated_at: string;
}
export type UserUpdateResponse = Response<UserUpdateResponseBody>;

// --- GET current session user ---
export interface UserGetCurrentResponseBody {
  session: {
    updated_at: string;
    expires_at: string;
  };
  user: {
    username: string;
    email: string;
    permission: Permission[];
    username_confirmed_at: string | null;
    updated_at: string;
  };
}
export type UserGetCurrentResponse = Response<UserGetCurrentResponseBody>;

// --- PATCH current session user: confirm the username ---
export type UserConfirmUsernameRequestBody = {
  username?: unknown;
};
export type UserConfirmUsernameRequest = Request<Record<string, never>, unknown, UserConfirmUsernameRequestBody>;

export interface UserConfirmUsernameResponseBody {
  username: string;
  email: string;
  permission: Permission[];
  username_confirmed_at: string | null;
  updated_at: string;
}
export type UserConfirmUsernameResponse = Response<UserConfirmUsernameResponseBody>;

export type GoogleAttachOutcome = "ready" | "account_conflict";
