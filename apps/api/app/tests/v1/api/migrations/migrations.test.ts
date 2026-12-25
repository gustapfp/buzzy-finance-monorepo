import { DB_POOL } from "infra/database/database";
import { cleanDatabase, migrationNames } from "../utils";
import { waitForServices } from "infra/scripts/waitForServices";

const MIGRATIONS_URL = `${process.env.BASE_URL}/api/v1/migrations`;

const everyMigration = () =>
  migrationNames().map((file) => ({
    path: expect.stringContaining(`/migrations/${file}`),
    name: file.replace(/\.ts$/, ""),
    timestamp: Number(file.split("_")[0]),
  }));

beforeAll(async () => {
  await waitForServices();
});
describe("/migrations Endpoint", () => {
  describe("GET api/v1/migrations", () => {
    let client: any;

    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
      } finally {
        client.release();
      }
    });

    it("Returns 200 and exactly the pending migrations", async () => {
      const response = await fetch(MIGRATIONS_URL);
      expect(response.status).toBe(200);
      const data = (await response.json()) as unknown[];
      expect(migrationNames().length).toBeGreaterThan(0);
      expect(data).toHaveLength(migrationNames().length);
      expect(data).toEqual(everyMigration());
    });
  });
  describe("POST /api/v1/migrations", () => {
    let client: any;

    beforeEach(async () => {
      client = await DB_POOL.connect();
      try {
        await cleanDatabase(client);
      } finally {
        client.release();
      }
    });

    it("Returns 201 with every migration applied and leaves none pending", async () => {
      const response = await fetch(MIGRATIONS_URL, {
        method: "POST",
      });
      expect(response.status).toBe(201);
      const data = (await response.json()) as { applied_migrations: unknown[] };
      expect(data.applied_migrations).toHaveLength(migrationNames().length);
      expect(data).toEqual({
        message: "All migrations applied successfully",
        applied_migrations: everyMigration(),
      });

      const pending = await fetch(MIGRATIONS_URL);
      expect(pending.status).toBe(200);
      expect(await pending.json()).toEqual([]);
    });
  });
  describe("Error Responses", () => {
    it("returns 405 when called with any other method", async () => {
      const deleteResponse = await fetch(MIGRATIONS_URL, {
        method: "DELETE",
      });
      expect(deleteResponse.status).toBe(405);

      const putResponse = await fetch(MIGRATIONS_URL, {
        method: "PUT",
      });
      expect(putResponse.status).toBe(405);

      const patchResponse = await fetch(MIGRATIONS_URL, {
        method: "PATCH",
      });
      expect(patchResponse.status).toBe(405);
    });
  });
});

afterAll(async () => {
  await DB_POOL.end();
});
