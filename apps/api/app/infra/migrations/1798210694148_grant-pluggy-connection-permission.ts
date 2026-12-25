import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.sql(`
    UPDATE users
    SET permission = array_append(permission, 'create:pluggy_connection:own')
    WHERE
      'create:session:own' = ANY(permission)
      AND NOT ('create:pluggy_connection:own' = ANY(permission));
  `);
}

export const down = false;
