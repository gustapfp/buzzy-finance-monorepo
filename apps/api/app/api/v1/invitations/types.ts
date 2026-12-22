import type { IncomingHttpHeaders } from "http";
import type { Request, Response } from "express";

export type ConnectionPeer = {
  remoteAddress: string | undefined;
  headers: IncomingHttpHeaders;
};

// ------ SCHEMAS ------

// --- POST ---
export interface InvitationCreateRequestBody {
  email?: unknown;
}
export type InvitationCreateRequest = Request<Record<string, never>, unknown, InvitationCreateRequestBody | undefined>;

export interface InvitationCreateResponseBody {
  username: string;
  email: string;
}
export type InvitationCreateResponse = Response<InvitationCreateResponseBody>;
