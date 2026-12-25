import { ServiceUnavailableError } from "infra/errors/ServiceUnavailable";
import { UNIQUE_VIOLATION } from "./consts";

// The violated constraint's name ("" when Postgres gave none), or undefined for any other error.
// `DB.query` wraps the driver's error as the cause of a ServiceUnavailableError; a pool client does not.
export const uniqueViolationOf = (err: unknown): string | undefined => {
  const pgError = err instanceof ServiceUnavailableError ? err.cause : err;
  if (typeof pgError !== "object" || pgError === null || !("code" in pgError) || pgError.code !== UNIQUE_VIOLATION) {
    return undefined;
  }
  return "constraint" in pgError && typeof pgError.constraint === "string" ? pgError.constraint : "";
};
