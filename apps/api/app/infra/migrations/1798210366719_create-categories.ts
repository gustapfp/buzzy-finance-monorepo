import { ColumnDefinitions, MigrationBuilder } from "node-pg-migrate";

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  const id = {
    type: "uuid",
    primaryKey: true,
    default: pgm.func("gen_random_uuid()"),
  };
  const timestamp = {
    type: "timestamptz",
    notNull: true,
    default: pgm.func("timezone('utc', now())"),
  };
  const owner = {
    type: "uuid",
    notNull: true,
    references: "users(id)",
    onDelete: "CASCADE" as const,
  };
  const category = {
    type: "uuid",
    notNull: true,
    references: "categories(id)",
    onDelete: "CASCADE" as const,
  };

  pgm.createTable("categories", {
    id,
    user_id: owner,
    origin_key: {
      type: "varchar",
    },
    name: {
      type: "varchar(40)",
      notNull: true,
    },
    name_key: {
      type: "text",
      notNull: true,
    },
    kind: {
      type: "varchar",
      notNull: true,
    },
    archived_at: {
      type: "timestamptz",
    },
    created_at: timestamp,
    updated_at: timestamp,
  });
  pgm.addConstraint("categories", "categories_kind_check", {
    check: "kind IN ('expense', 'income', 'transfer')",
  });
  pgm.addConstraint("categories", "categories_user_id_origin_key_unique", {
    unique: ["user_id", "origin_key"],
  });
  pgm.addConstraint("categories", "categories_user_id_name_key_unique", {
    unique: ["user_id", "name_key"],
  });

  pgm.createTable("tags", {
    id,
    category_id: category,
    name: {
      type: "varchar(40)",
      notNull: true,
    },
    name_key: {
      type: "text",
      notNull: true,
    },
    archived_at: {
      type: "timestamptz",
    },
    created_at: timestamp,
    updated_at: timestamp,
  });
  pgm.addConstraint("tags", "tags_category_id_name_key_unique", {
    unique: ["category_id", "name_key"],
  });
  pgm.addConstraint("tags", "tags_id_category_id_unique", {
    unique: ["id", "category_id"],
  });

  pgm.createTable("classification_rules", {
    id,
    user_id: owner,
    text: {
      type: "varchar(100)",
      notNull: true,
    },
    text_key: {
      type: "text",
      notNull: true,
    },
    category_id: category,
    tag_id: {
      type: "uuid",
    },
    created_at: timestamp,
    updated_at: timestamp,
  });
  pgm.addConstraint("classification_rules", "classification_rules_user_id_text_key_unique", {
    unique: ["user_id", "text_key"],
  });
  pgm.addConstraint("classification_rules", "classification_rules_tag_id_category_id_fkey", {
    foreignKeys: {
      columns: ["tag_id", "category_id"],
      references: "tags(id, category_id)",
      onDelete: "CASCADE",
    },
  });
}

export const down = false;
