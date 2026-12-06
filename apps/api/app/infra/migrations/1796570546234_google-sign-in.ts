import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.addColumn("users", {
    username_confirmed_at: {
      type: "timestamptz",
      default: pgm.func("timezone('utc', now())"),
    },
  });
  pgm.sql("UPDATE users SET username_confirmed_at = created_at;");

  pgm.addConstraint("account", "account_provider_id_account_id_unique", {
    unique: ["provider_id", "account_id"],
  });
}

export const down = false;
