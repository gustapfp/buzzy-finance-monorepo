import { resolve } from "path";
import type { BaseMigrationsConfig, DatabaseConfig } from "./types";
import { getSSLMode } from "./utils";

export const DATABASE_CONFIG: DatabaseConfig = {
  host: process.env.POSTGRES_HOST ?? "localhost",
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  database: process.env.POSTGRES_DB as string,
  user: process.env.POSTGRES_USER as string,
  password: process.env.POSTGRES_PASSWORD as string,
  ssl: process.env.POSTGRES_SSL === "false" ? false : getSSLMode(process.env.NODE_ENV as string),
};

export const MIGRATIONS_CONFIG: BaseMigrationsConfig = {
  databaseUrl: String(process.env.DATABASE_URL),
  dir: resolve(__dirname, "migrations"),
  direction: "up",
  verbose: false,
  dryRun: false,
  migrationsTable: "pgmigrations",
  // The build emits .d.ts and .map files next to each compiled migration; the runner would try to load them.
  ignorePattern: String.raw`(\..*|.*\.d\.ts|.*\.map)`,
};
