import type { CategoryKind, StartingCategory } from "./types";

// A key is stored in people's rows and mapped from Pluggy's categories: once shipped it is never renamed or reused.
export const STARTING_SET: StartingCategory[] = [
  { kind: "expense", key: "alimentacao", name: "Alimentação" },
  { kind: "expense", key: "moradia", name: "Moradia" },
  { kind: "expense", key: "transporte", name: "Transporte" },
  { kind: "expense", key: "saude", name: "Saúde" },
  { kind: "expense", key: "educacao", name: "Educação" },
  { kind: "expense", key: "lazer", name: "Lazer" },
  { kind: "expense", key: "assinaturas", name: "Assinaturas" },
  { kind: "expense", key: "compras", name: "Compras" },
  { kind: "expense", key: "viagem", name: "Viagem" },
  { kind: "expense", key: "seguros", name: "Seguros" },
  { kind: "expense", key: "impostos", name: "Impostos" },
  { kind: "expense", key: "tarifas-e-juros", name: "Tarifas e juros" },
  { kind: "expense", key: "emprestimos-e-financiamentos", name: "Empréstimos e financiamentos" },
  { kind: "expense", key: "doacoes", name: "Doações" },
  { kind: "expense", key: "outros", name: "Outros" },
  { kind: "income", key: "salario", name: "Salário" },
  { kind: "income", key: "aposentadoria-e-beneficios", name: "Aposentadoria e benefícios" },
  { kind: "income", key: "renda-extra", name: "Renda extra" },
  { kind: "income", key: "rendimentos", name: "Rendimentos" },
  { kind: "income", key: "outras-receitas", name: "Outras receitas" },
  { kind: "transfer", key: "entre-minhas-contas", name: "Entre minhas contas" },
  { kind: "transfer", key: "pagamento-de-fatura", name: "Pagamento de fatura" },
  { kind: "transfer", key: "investimentos", name: "Investimentos" },
];

// One lock per person, held until the transaction ends: shared by whoever adds categories or writes rules,
// exclusive for the erase.
export const LOCK_SET_FOR_ADDING_STATEMENT = `
SELECT pg_advisory_xact_lock_shared(hashtextextended('categories:' || $1::text, 0));
`;

export const LOCK_SET_FOR_ERASING_STATEMENT = `
SELECT pg_advisory_xact_lock(hashtextextended('categories:' || $1::text, 0));
`;

export const HAS_ANY_CATEGORY_STATEMENT = `
SELECT 1
FROM categories
WHERE
  user_id = $1
LIMIT
  1;
`;

export const COPY_STARTING_SET_STATEMENT = `
INSERT INTO categories (user_id, origin_key, name, name_key, kind)
SELECT $1, entry.origin_key, entry.name, entry.name_key, entry.kind
FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS entry (origin_key, name, name_key, kind)
ON CONFLICT DO NOTHING;
`;

// The kinds sort alphabetically in the order the API promises: expense, income, transfer.
export const LIST_CATEGORIES_STATEMENT = `
SELECT *
FROM categories
WHERE
  user_id = $1
  AND (archived_at IS NULL OR $2)
ORDER BY
  kind COLLATE "C",
  name_key COLLATE "C";
`;

export const CATEGORY_KINDS: CategoryKind[] = ["expense", "income", "transfer"];

export const NAME_MAX_LENGTH = 40;

export const GET_CATEGORY_STATEMENT = `
SELECT *
FROM categories
WHERE
  id = $1
  AND user_id = $2;
`;

export const GET_CATEGORY_NAME_HOLDER_STATEMENT = `
SELECT archived_at
FROM categories
WHERE
  user_id = $1
  AND name_key = $2
  AND id IS DISTINCT FROM $3;
`;

export const INSERT_CATEGORY_STATEMENT = `
INSERT INTO categories (user_id, name, name_key, kind)
VALUES ($1, $2, $3, $4)
RETURNING *;
`;

export const UPDATE_CATEGORY_STATEMENT = `
UPDATE categories
SET
  name = COALESCE($3, name),
  name_key = COALESCE($4, name_key),
  archived_at = CASE WHEN $5 THEN NULL ELSE archived_at END,
  updated_at = timezone('utc', now())
WHERE
  id = $1
  AND user_id = $2
RETURNING *;
`;

export const ARCHIVE_CATEGORY_STATEMENT = `
UPDATE categories
SET
  archived_at = timezone('utc', now()),
  updated_at = timezone('utc', now())
WHERE
  id = $1
  AND user_id = $2
  AND archived_at IS NULL;
`;

export const GET_ACTIVE_CATEGORY_BY_ORIGIN_KEY_STATEMENT = `
SELECT id
FROM categories
WHERE
  user_id = $1
  AND origin_key = $2
  AND archived_at IS NULL;
`;

export const LIST_TAGS_STATEMENT = `
SELECT tags.*
FROM tags
JOIN categories ON categories.id = tags.category_id
WHERE
  categories.user_id = $1
  AND (tags.archived_at IS NULL OR $2)
ORDER BY
  tags.name_key COLLATE "C";
`;

export const GET_TAG_STATEMENT = `
SELECT tags.*
FROM tags
JOIN categories ON categories.id = tags.category_id
WHERE
  tags.id = $1
  AND categories.user_id = $2;
`;

export const GET_TAG_NAME_HOLDER_STATEMENT = `
SELECT archived_at
FROM tags
WHERE
  category_id = $1
  AND name_key = $2
  AND id IS DISTINCT FROM $3;
`;

// The lock makes a category that is being archived at the same moment answer no row.
export const INSERT_TAG_STATEMENT = `
INSERT INTO tags (category_id, name, name_key)
SELECT id, $3, $4
FROM categories
WHERE
  id = $1
  AND user_id = $2
  AND archived_at IS NULL
FOR SHARE
RETURNING *;
`;

export const UPDATE_TAG_STATEMENT = `
UPDATE tags
SET
  name = COALESCE($3, tags.name),
  name_key = COALESCE($4, tags.name_key),
  archived_at = CASE WHEN $5 THEN NULL ELSE tags.archived_at END,
  updated_at = timezone('utc', now())
FROM categories
WHERE
  tags.id = $1
  AND categories.id = tags.category_id
  AND categories.user_id = $2
RETURNING tags.*;
`;

export const ARCHIVE_TAG_STATEMENT = `
UPDATE tags
SET
  archived_at = timezone('utc', now()),
  updated_at = timezone('utc', now())
FROM categories
WHERE
  tags.id = $1
  AND categories.id = tags.category_id
  AND categories.user_id = $2
  AND tags.archived_at IS NULL;
`;

export const DELETE_ALL_RULES_STATEMENT = `
DELETE FROM classification_rules
WHERE
  user_id = $1;
`;

export const DELETE_ALL_CATEGORIES_STATEMENT = `
DELETE FROM categories
WHERE
  user_id = $1;
`;
