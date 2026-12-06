import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

// Better Auth finds a user by `email = lower(input)`, so a row stored in mixed case would get a second
// row from a Google sign-up instead of the attach (D1). Rows written before sign-up moved to Better Auth
// kept the email as typed.
export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql("UPDATE users SET email = LOWER(email) WHERE email <> LOWER(email);");
  pgm.sql("CREATE UNIQUE INDEX users_email_lower_unique ON users (LOWER(email));");
}

export const down = false;
