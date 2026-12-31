import type { Request, Response } from "express";

export type NotificationKind =
  | "connection_attention"
  | "bank_attention"
  | "bank_repeated"
  | "secret_expiring"
  | "authorization_expiring";

export interface NewNotification {
  userId: string;
  kind: NotificationKind;
  // Buzzy's id of what it is about, followed by `:<reason>` for the two attention kinds.
  subject: string;
  // What the web app needs to write the sentence.
  data: Record<string, unknown>;
}

export interface Notification {
  id: string;
  kind: NotificationKind;
  subject: string;
  data: Record<string, unknown>;
  read_at: Date | null;
  created_at: Date;
}

// ------ SCHEMAS ------
export interface NotificationResponseBody {
  id: string;
  kind: NotificationKind;
  subject: string;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}
export type NotificationListResponse = Response<NotificationResponseBody[]>;

// --- PATCH ---
export interface NotificationReadRequestBody {
  read?: unknown;
}
export type NotificationReadRequest = Request<{ id: string }, unknown, NotificationReadRequestBody | undefined>;
export type NotificationResponse = Response<NotificationResponseBody>;
