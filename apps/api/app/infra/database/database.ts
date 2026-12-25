import { Client, Pool } from "pg";
import type { PoolClient, QueryResult, QueryResultRow } from "pg";
import type { DatabaseStatusResponse } from "../types";
import { DATABASE_CONFIG } from "../consts";
import { logger } from "../../api/utils/logger";
import { ServiceUnavailableError } from "infra/errors/ServiceUnavailable";
import { BaseError } from "infra/errors/BaseError";
import { BaseErrorResponse } from "infra/errors/types";

export const createClient = (): Client => {
  const client = new Client(DATABASE_CONFIG);
  return client;
};

export const DB_POOL: Pool = new Pool({
  ...DATABASE_CONFIG,
  max: 102,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 2000,
  maxLifetimeSeconds: 60,
});

export const databaseStatus = async (): Promise<DatabaseStatusResponse | BaseErrorResponse> => {
  let client: any;
  const dbHealthStatement = `
  SELECT
    (
      SELECT count(*)::int FROM pg_stat_database
      WHERE datname = $1
    ) AS active_connections,

    current_setting('server_version') AS server_version,
    current_setting('max_connections')::int AS max_connections
  `;

  const updateAt = new Date().toISOString();

  try {
    client = await DB_POOL.connect();
    const dbHealthResponse: QueryResult = await client.query({
      text: dbHealthStatement,
      values: [DATABASE_CONFIG.database],
    });
    const dbHealthRows: QueryResultRow = dbHealthResponse.rows[0];

    return {
      update_at: updateAt,
      postgres_version: `V${dbHealthRows.server_version}`,
      max_connections: dbHealthRows.max_connections,
      active_connections: dbHealthRows.active_connections,
      db_message: "Database connection ok...",
      status_code: 200,
    };
  } catch (err) {
    logger.error(err, "database health check failed");
    const dbConnectionError = new ServiceUnavailableError(err, "Database");
    return dbConnectionError.toJSON();
  } finally {
    await client?.release(true);
  }
};

const query = async (statement: string, values: any[]): Promise<QueryResult<any>> => {
  let client: any;

  try {
    client = await DB_POOL.connect();
    const queryResult = await client.query(statement, values);
    return queryResult;
  } catch (err) {
    logger.error(err, "Unable to make query");
    throw new ServiceUnavailableError(err, "Database");
  } finally {
    await client?.release(true);
  }
};

const connectForTransaction = async (): Promise<PoolClient> => {
  try {
    return await DB_POOL.connect();
  } catch (err) {
    logger.error(err, "Unable to start the transaction");
    throw new ServiceUnavailableError(err, "Database");
  }
};

const transaction = async <T>(work: (client: PoolClient) => Promise<T>): Promise<T> => {
  const client = await connectForTransaction();
  let isBroken = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    if (!(err instanceof BaseError)) {
      logger.error(err, "Unable to finish the transaction");
    }
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      isBroken = true;
      logger.error(rollbackError, "Unable to roll the transaction back");
    }
    throw err;
  } finally {
    client.release(isBroken);
  }
};

export const DB = {
  query,
  transaction,
};
