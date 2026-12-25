import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createTable("notifications", {
    id: {
      type: "uuid",
      primaryKey: true,
      default: pgm.func("gen_random_uuid()"),
    },
    user_id: {
      type: "uuid",
      notNull: true,
      references: "users(id)",
      onDelete: "CASCADE",
    },
    kind: {
      type: "text",
      notNull: true,
    },
    subject: {
      type: "text",
      notNull: true,
    },
    data: {
      type: "jsonb",
      notNull: true,
      default: "{}",
    },
    // The first day of the São Paulo month the row was written in.
    month: {
      type: "date",
      expressionGenerated: "date_trunc('month', created_at AT TIME ZONE 'America/Sao_Paulo')::date",
    },
    read_at: {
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
  pgm.addConstraint("notifications", "notifications_user_id_kind_subject_month_unique", {
    unique: ["user_id", "kind", "subject", "month"],
  });
}

export const down = false;
