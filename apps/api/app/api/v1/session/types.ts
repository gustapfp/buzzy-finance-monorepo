import type { Request, Response } from "express";
import type { User } from "../users/types";

export interface Session {
  id: string;
  token: string;
  expires_at: Date;
  user_id: string;
  user_agent: string;
  timezone: string;
  created_at: Date;
  updated_at: Date;
}

export interface BaseSession {
  user_id: string;
  user_agent: string;
}

export interface Login {
  email: string;
  password: string;
  userAgent: string;
}

export interface SessionUser {
  session: Session;
  user: User;
}

export interface LoginRequestBody {
  email: string;
  password: string;
}
export type LoginRequest = Request<Record<string, never>, any, LoginRequestBody | undefined>;

export type LoginResponseBody = Record<string, never>;
export type LoginResponse = Response<LoginResponseBody>;

export type GoogleRefusalCode =
  | "access_denied"
  | "email_not_verified"
  | "account_conflict"
  | "not_invited"
  | "try_again";

export interface GoogleRedirect {
  location: string;
  cookies: string[];
}
