export const CLIENT_SECRET_MAX_LENGTH = 512;

export const GET_CONNECTION_STATEMENT = `
SELECT id, client_id, client_secret, attention_reason, revision
FROM pluggy_connections
WHERE
  user_id = $1;
`;

// A first save needs a row to notice what happens while it waits on Pluggy: "delete my data" removes the row and a
// disconnect raises its revision. Until the first save ends, `updated_at` tells whether another save started too.
export const START_SAVE_STATEMENT = `
INSERT INTO pluggy_connections (user_id)
VALUES ($1)
ON CONFLICT (user_id) DO UPDATE
SET
  updated_at = CASE
    WHEN pluggy_connections.revision = 0 THEN now()
    ELSE pluggy_connections.updated_at
  END
RETURNING id, revision;
`;

// Leaves the row when another save started after the one that created it: that save may still need it.
// So two overlapping first saves that are both refused can leave an empty row, which reads as not connected.
export const DELETE_UNUSED_CONNECTION_STATEMENT = `
DELETE FROM pluggy_connections
WHERE
  id = $1
  AND revision = 0
  AND updated_at = created_at;
`;

export const SAVE_CREDENTIALS_STATEMENT = `
UPDATE pluggy_connections
SET
  client_id = $3,
  client_secret = $4,
  secret_saved_at = now(),
  attention_reason = NULL,
  failing_since = NULL,
  revision = revision + 1,
  updated_at = now()
WHERE
  id = $1
  AND revision = $2
RETURNING id;
`;

export const LOCK_UNCHANGED_CONNECTION_STATEMENT = `
SELECT id
FROM pluggy_connections
WHERE
  id = $1
  AND revision = $2
FOR UPDATE;
`;

export const MARK_SECRET_EXPIRED_STATEMENT = `
UPDATE pluggy_connections
SET
  attention_reason = 'secret_expired',
  failing_since = NULL,
  updated_at = now()
WHERE
  id = $1;
`;

export const LIST_BANKS_STATEMENT = `
SELECT pluggy_items.*
FROM pluggy_items
JOIN pluggy_connections ON pluggy_connections.id = pluggy_items.connection_id
WHERE
  pluggy_connections.user_id = $1
  AND pluggy_items.removed_at IS NULL
ORDER BY pluggy_items.created_at, pluggy_items.id;
`;

export const GET_REMOVAL_OF_ITEM_STATEMENT = `
SELECT removed_at
FROM pluggy_items
WHERE
  connection_id = $1
  AND pluggy_item_id = $2;
`;

export const INSERT_BANK_STATEMENT = `
INSERT INTO pluggy_items (connection_id, pluggy_item_id, attention_reason, consent_expires_at, failing_since)
VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN (now() AT TIME ZONE 'America/Sao_Paulo')::date END)
RETURNING *;
`;

export const UPDATE_BANK_STATEMENT = `
UPDATE pluggy_items
SET
  pluggy_item_id = $2,
  attention_reason = $3,
  consent_expires_at = $4,
  accounts_checked_at = CASE
    WHEN removed_at IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM pluggy_item_accounts
      WHERE item_id = pluggy_items.id
    ) THEN NULL
    ELSE accounts_checked_at
  END,
  failing_since = CASE
    WHEN $5::boolean THEN COALESCE(failing_since, (now() AT TIME ZONE 'America/Sao_Paulo')::date)
  END,
  removed_at = NULL,
  updated_at = now()
WHERE
  id = $1
RETURNING *;
`;

export const LOCK_CONNECTION_OF_BANK_STATEMENT = `
SELECT pluggy_connections.id
FROM pluggy_connections
JOIN pluggy_items ON pluggy_items.connection_id = pluggy_connections.id
WHERE
  pluggy_items.id = $1
FOR UPDATE OF pluggy_connections;
`;

export const LIST_BANKS_WITH_ACCOUNTS_STATEMENT = `
SELECT
  pluggy_items.*,
  COALESCE(
    (
      SELECT json_agg(json_build_object('kind', kind, 'number', number))
      FROM pluggy_item_accounts
      WHERE item_id = pluggy_items.id
    ),
    '[]'
  ) AS accounts
FROM pluggy_items
WHERE
  connection_id = $1
ORDER BY created_at DESC, id;
`;

export const MARK_BANK_NEEDS_ATTENTION_STATEMENT = `
UPDATE pluggy_items
SET
  attention_reason = $2,
  failing_since = NULL,
  updated_at = now()
WHERE
  id = $1;
`;

export const RETIRE_BANKS_STATEMENT = `
UPDATE pluggy_items
SET
  removed_at = now(),
  updated_at = now()
WHERE
  id = ANY($1::uuid[])
  AND removed_at IS NULL;
`;

export const DELETE_BANK_STATEMENT = `
DELETE FROM pluggy_items
WHERE
  id = $1;
`;

export const DELETE_ACCOUNTS_STATEMENT = `
DELETE FROM pluggy_item_accounts
WHERE
  item_id = $1;
`;

// Two cards of one bank can end in the same four digits.
export const INSERT_ACCOUNTS_STATEMENT = `
INSERT INTO pluggy_item_accounts (item_id, kind, number)
SELECT $1, kind, number
FROM unnest($2::text[], $3::text[]) AS accounts (kind, number)
ON CONFLICT DO NOTHING;
`;

export const MARK_ACCOUNTS_CHECKED_STATEMENT = `
UPDATE pluggy_items
SET
  accounts_checked_at = now(),
  updated_at = now()
WHERE
  id = $1;
`;

export const DISCONNECT_STATEMENT = `
UPDATE pluggy_connections
SET
  client_id = NULL,
  client_secret = NULL,
  secret_saved_at = NULL,
  attention_reason = NULL,
  failing_since = NULL,
  revision = revision + 1,
  updated_at = now()
WHERE
  user_id = $1;
`;

// Takes the lock an add holds while it compares banks, so a bank never leaves the list in the middle of a comparison.
export const REMOVE_BANK_STATEMENT = `
WITH connection AS (
  SELECT id
  FROM pluggy_connections
  WHERE
    user_id = $2
  FOR UPDATE
)
UPDATE pluggy_items
SET
  removed_at = COALESCE(removed_at, now()),
  updated_at = now()
FROM connection
WHERE
  pluggy_items.id = $1
  AND pluggy_items.connection_id = connection.id
RETURNING pluggy_items.id;
`;

export const DELETE_CONNECTION_OF_USER_STATEMENT = `
DELETE FROM pluggy_connections
WHERE
  user_id = $1;
`;
