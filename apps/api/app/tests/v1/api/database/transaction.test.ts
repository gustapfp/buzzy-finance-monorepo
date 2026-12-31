import { Client, PoolClient } from "pg";
import { logger } from "api/utils/logger";
import { createClient, DB_POOL } from "infra/database/database";
import { inTransaction } from "infra/database/transaction";
import { ServiceUnavailableError } from "infra/errors/ServiceUnavailable";
import { waitForServices } from "infra/scripts/waitForServices";
import { applyMigrations, cleanDatabase } from "../utils";

let client: Client;
let logged: jest.SpyInstance;

const INSERT_USER = "INSERT INTO users (username, email) VALUES ('alice', 'alice@test.com')";

const nap = () => new Promise((resolve) => setTimeout(resolve, 200));

const failureOf = async (work: (transaction: PoolClient) => Promise<unknown>): Promise<unknown> => {
  try {
    await inTransaction(work);
  } catch (err) {
    return err;
  }
  throw new Error("the transaction did not fail");
};

const expectUnavailable = (failure: unknown, code: string) => {
  expect(failure).toBeInstanceOf(ServiceUnavailableError);
  const { cause } = failure as ServiceUnavailableError;
  expect(cause).toMatchObject({ code });
  expect(logged).toHaveBeenCalledTimes(1);
  expect(logged).toHaveBeenCalledWith(cause, expect.any(String));
};

const expectNothingSavedAndTheNextOneRuns = async () => {
  expect((await client.query("SELECT 1 FROM users")).rows).toEqual([]);
  expect((await inTransaction((transaction) => transaction.query("SELECT 1 AS one"))).rows).toEqual([{ one: 1 }]);
};

beforeAll(async () => {
  await waitForServices();
  client = createClient();
  await client.connect();
});

afterAll(async () => {
  await client.end();
  await DB_POOL.end();
});

beforeEach(async () => {
  await cleanDatabase(client);
  await applyMigrations();
  logged = jest.spyOn(logger, "error");
});

afterEach(() => {
  logged.mockRestore();
});

// An error event that nobody listens to is an uncaught exception, and Jest fails the test that is running: the nap
// keeps the test running until a late one arrives.
describe("inTransaction", () => {
  test("a connection lost during a query answers ServiceUnavailableError and destroys the client", async () => {
    const failure = await failureOf(async (transaction) => {
      await transaction.query(INSERT_USER);
      await transaction.query("SELECT pg_terminate_backend(pg_backend_pid())");
    });
    await nap();

    expectUnavailable(failure, "57P01");
    expect(DB_POOL.totalCount).toBe(0);
    await expectNothingSavedAndTheNextOneRuns();
  });

  test("a connection lost between two queries answers ServiceUnavailableError and destroys the client", async () => {
    const before = DB_POOL.totalCount;
    const failure = await failureOf(async (transaction) => {
      await transaction.query(INSERT_USER);
      const backend = await transaction.query("SELECT pg_backend_pid() AS pid");
      await client.query("SELECT pg_terminate_backend($1)", [backend.rows[0].pid]);
      await nap();
      await transaction.query("SELECT 1");
    });
    await nap();

    expectUnavailable(failure, "57P01");
    expect(DB_POOL.totalCount).toBe(Math.max(before - 1, 0));
    await expectNothingSavedAndTheNextOneRuns();
  });

  test("a statement that fails rolls back and returns the same client to the pool with no listener left", async () => {
    const used: PoolClient[] = [];
    await inTransaction(async (transaction) => used.push(transaction));
    const listeners = used[0]?.listenerCount("error");

    const failure = await failureOf(async (transaction) => {
      used.push(transaction);
      await transaction.query(INSERT_USER);
      await transaction.query("SELECT 1/0");
    });

    expectUnavailable(failure, "22012");
    await expectNothingSavedAndTheNextOneRuns();
    expect(used[1]).toBe(used[0]);
    expect(listeners).toBe(1);
    expect(used[0]?.listenerCount("error")).toBe(1);
  });

  const connectAnswers = () => jest.spyOn(DB_POOL, "connect") as unknown as jest.SpyInstance<Promise<PoolClient>>;

  test("a rollback that fails keeps the first error as the cause and destroys the client", async () => {
    const gone = Object.assign(new Error("the connection is gone"), { code: "57P01" });
    const release = jest.fn();
    const query = jest.fn(async (statement: string) => {
      if (statement === "ROLLBACK") {
        throw gone;
      }
    });
    const connect = connectAnswers();
    connect.mockResolvedValue({ query, release, on: jest.fn(), off: jest.fn() } as unknown as PoolClient);
    const first = Object.assign(new Error("the work failed"), { code: "22012" });
    try {
      const failure = await failureOf(() => Promise.reject(first));

      expectUnavailable(failure, "22012");
      expect((failure as ServiceUnavailableError).cause).toBe(first);
      expect(release.mock.calls).toEqual([[gone]]);
    } finally {
      connect.mockRestore();
    }
  });

  test("a transaction that gets no connection answers ServiceUnavailableError and does no work", async () => {
    const connect = connectAnswers();
    connect.mockRejectedValue(Object.assign(new Error("no connection"), { code: "ECONNREFUSED" }));
    const work = jest.fn();
    try {
      expectUnavailable(await failureOf(work), "ECONNREFUSED");
      expect(work).not.toHaveBeenCalled();
    } finally {
      connect.mockRestore();
    }
  });
});
