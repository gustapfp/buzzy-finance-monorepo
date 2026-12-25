import type { PoolClient } from "pg";
import { DB, DB_POOL } from "infra/database/database";

test("a rollback that fails keeps the first error and discards the client", async () => {
  const release = jest.fn();
  const query = jest.fn(async (statement: string) => {
    if (statement === "ROLLBACK") {
      throw new Error("the connection is gone");
    }
  });
  const connect = jest.spyOn(DB_POOL, "connect") as unknown as jest.SpyInstance<Promise<PoolClient>>;
  connect.mockResolvedValue({ query, release } as unknown as PoolClient);
  const first = new Error("the work failed");
  try {
    await expect(DB.transaction(() => Promise.reject(first))).rejects.toBe(first);
  } finally {
    connect.mockRestore();
  }

  expect(release.mock.calls).toEqual([[true]]);
});

test("a transaction that gets no connection is a 503 of the database", async () => {
  const connect = jest.spyOn(DB_POOL, "connect") as unknown as jest.SpyInstance<Promise<PoolClient>>;
  connect.mockRejectedValue(new Error("no connection"));
  const work = jest.fn();
  try {
    await expect(DB.transaction(work)).rejects.toMatchObject({ name: "service_unavailable_error", status_code: 503 });
  } finally {
    connect.mockRestore();
  }

  expect(work).not.toHaveBeenCalled();
});
