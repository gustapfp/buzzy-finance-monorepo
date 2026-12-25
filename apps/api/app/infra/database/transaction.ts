import type { PoolClient } from "pg";
import { logger } from "api/utils/logger";
import { BaseError } from "infra/errors/BaseError";
import { ServiceUnavailableError } from "infra/errors/ServiceUnavailable";
import { DB_POOL } from "./database";
import { uniqueViolationOf } from "./uniqueViolation";

// Fails as `DB.query` does: the driver's error is the cause of a ServiceUnavailableError.
export const inTransaction = async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
  let client: PoolClient | undefined;
  try {
    client = await DB_POOL.connect();
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client?.query("ROLLBACK");
    if (err instanceof BaseError) {
      throw err;
    }
    if (uniqueViolationOf(err) === undefined) {
      logger.error(err, "Unable to run the transaction");
    }
    throw new ServiceUnavailableError(err, "Database");
  } finally {
    client?.release();
  }
};
