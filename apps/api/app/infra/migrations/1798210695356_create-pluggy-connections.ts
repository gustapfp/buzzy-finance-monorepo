import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable("pluggy_connections", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    user_id: {
      type: "uuid",
      notNull: true,
      unique: true,
      references: "users(id)",
      onDelete: "CASCADE",
    },
    client_id: {
      type: "text",
    },
    client_secret: {
      type: "text",
    },
    secret_saved_at: {
      type: "timestamptz",
    },
    attention_reason: {
      type: "text",
    },
    failing_since: {
      type: "date",
    },
    revision: {
      type: "integer",
      notNull: true,
      default: 0,
    },
    created_at: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("timezone('utc', now())"),
    },
    updated_at: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("timezone('utc', now())"),
    },
  });
}

export const down = false;
