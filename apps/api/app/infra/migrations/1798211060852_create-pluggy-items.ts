import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable("pluggy_items", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    connection_id: {
      type: "uuid",
      notNull: true,
      references: "pluggy_connections(id)",
      onDelete: "CASCADE",
    },
    pluggy_item_id: {
      type: "uuid",
      notNull: true,
    },
    attention_reason: {
      type: "text",
    },
    failing_since: {
      type: "date",
    },
    consent_expires_at: {
      type: "timestamptz",
    },
    removed_at: {
      type: "timestamptz",
    },
    accounts_checked_at: {
      type: "timestamptz",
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
  pgm.addConstraint("pluggy_items", "pluggy_items_connection_id_pluggy_item_id_unique", {
    unique: ["connection_id", "pluggy_item_id"],
  });
}

export const down = false;
