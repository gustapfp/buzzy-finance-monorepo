export const LIST_RULES_STATEMENT = `
SELECT *
FROM classification_rules
WHERE
  user_id = $1
ORDER BY
  created_at DESC,
  id;
`;

export const RULE_TEXT_MIN_LENGTH = 3;

export const RULE_TEXT_MAX_LENGTH = 100;

export const LOCK_ACTIVE_CATEGORY_STATEMENT = `
SELECT id
FROM categories
WHERE
  id = $1
  AND user_id = $2
  AND archived_at IS NULL
FOR SHARE;
`;

export const LOCK_ACTIVE_TAG_STATEMENT = `
SELECT id
FROM tags
WHERE
  id = $1
  AND category_id = $2
  AND archived_at IS NULL
FOR SHARE;
`;

export const LOCK_RULE_STATEMENT = `
SELECT *
FROM classification_rules
WHERE
  id = $1
  AND user_id = $2
FOR UPDATE;
`;

export const INSERT_RULE_STATEMENT = `
INSERT INTO classification_rules (user_id, text, text_key, category_id, tag_id)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;
`;

export const UPDATE_RULE_STATEMENT = `
UPDATE classification_rules
SET
  text = $2,
  text_key = $3,
  category_id = $4,
  tag_id = $5,
  updated_at = timezone('utc', now())
WHERE
  id = $1
RETURNING *;
`;

export const DELETE_RULE_STATEMENT = `
DELETE FROM classification_rules
WHERE
  id = $1
  AND user_id = $2
RETURNING id;
`;

export const MATCH_RULE_STATEMENT = `
SELECT
  rule.category_id,
  tags.id AS tag_id
FROM classification_rules rule
JOIN categories ON categories.id = rule.category_id AND categories.archived_at IS NULL
LEFT JOIN tags ON tags.id = rule.tag_id AND tags.archived_at IS NULL
WHERE
  rule.user_id = $1
  AND strpos($2, rule.text_key) > 0
ORDER BY
  char_length(rule.text_key) DESC,
  rule.created_at DESC
LIMIT
  1;
`;
