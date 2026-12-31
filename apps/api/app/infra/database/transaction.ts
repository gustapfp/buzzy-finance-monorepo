import type { PoolClient } from "pg";
import { logger } from "api/utils/logger";
import { BaseError } from "infra/errors/BaseError";
import { ServiceUnavailableError } from "infra/errors/ServiceUnavailable";
import { DB_POOL } from "./database";
import { uniqueViolationOf } from "./uniqueViolation";

// Fails as `DB.query` does: the driver's error is the cause of a ServiceUnavailableError.
export const inTransaction = async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
  let client: PoolClient | undefined;
  let lost: Error | undefined;
  // The pool stops listening to a client it hands out, and an error event with no listener ends the process.
  const onLost = (err: Error) => {
    lost ??= err;
  };
  try {
    client = await DB_POOL.connect();
    client.on("error", onLost);
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    // Once the connection is lost, a query only says that the client cannot be used.
    const cause = lost ?? err;
    await client?.query("ROLLBACK").catch(onLost);
    if (err instanceof BaseError) {
      throw err;
    }
    if (uniqueViolationOf(cause) === undefined) {
      logger.error(cause, "Unable to run the transaction");
    }
    throw new ServiceUnavailableError(cause, "Database");
  } finally {
    if (lost === undefined) {
      client?.off("error", onLost);
    }
    client?.release(lost);
  }
};
