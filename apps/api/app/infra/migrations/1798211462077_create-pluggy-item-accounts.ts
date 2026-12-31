import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable(
    "pluggy_item_accounts",
    {
      item_id: {
        type: "uuid",
        notNull: true,
        references: "pluggy_items(id)",
        onDelete: "CASCADE",
      },
      kind: {
        type: "text",
        notNull: true,
      },
      number: {
        type: "text",
        notNull: true,
      },
      created_at: {
        type: "timestamptz",
        notNull: true,
        default: pgm.func("timezone('utc', now())"),
      },
    },
    { constraints: { primaryKey: ["item_id", "kind", "number"] } },
  );
}

export const down = false;
