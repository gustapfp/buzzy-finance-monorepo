import { NotFoundError } from "infra/errors/NotFoundError";
import type { ConnectionPeer } from "./types";

const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const EMAIL_MAX_LENGTH = 80;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isForwardingHeader = (name: string): boolean => {
  const header = name.toLowerCase();
  return header === "forwarded" || header === "via" || header.startsWith("x-forwarded-");
};

// Reads the TCP peer, never `request.ip`: that one follows X-Forwarded-For as soon as `trust proxy` is set.
export const isDirectRequest = ({ remoteAddress, headers }: ConnectionPeer): boolean =>
  remoteAddress !== undefined &&
  LOOPBACK_ADDRESSES.has(remoteAddress) &&
  !Object.keys(headers).some((name) => isForwardingHeader(name));

export const routeNotFound = () => new NotFoundError(null, "Not found", "Check the address and try again.");

export const emailIsValid = (email: unknown): email is string =>
  typeof email === "string" && email.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(email);
