import { EMAIL_MAX_LENGTH, EMAIL_PATTERN, LOOPBACK_ADDRESSES } from "./consts";
import type { ConnectionPeer } from "./types";

const isForwardingHeader = (name: string): boolean => {
  const header = name.toLowerCase();
  return header === "forwarded" || header === "via" || header.startsWith("x-forwarded-");
};

export const isDirectRequest = ({ remoteAddress, headers }: ConnectionPeer): boolean =>
  remoteAddress !== undefined &&
  LOOPBACK_ADDRESSES.has(remoteAddress) &&
  !Object.keys(headers).some((name) => isForwardingHeader(name));

export const emailIsValid = (email: unknown): email is string =>
  typeof email === "string" && email.length <= EMAIL_MAX_LENGTH && EMAIL_PATTERN.test(email);
