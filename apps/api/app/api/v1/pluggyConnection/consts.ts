export const CLIENT_SECRET_MAX_LENGTH = 512;

export const GET_CONNECTION_STATEMENT = `
SELECT id, client_id, client_secret, attention_reason, revision
FROM pluggy_connections
WHERE
  user_id = $1;
`;

// A first save needs a row to notice what happens while it waits on Pluggy: "delete my data" removes the row and a
// disconnect raises its revision.
export const START_SAVE_STATEMENT = `
INSERT INTO pluggy_connections (user_id)
VALUES ($1)
ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
RETURNING id, revision;
`;

export const DELETE_UNUSED_CONNECTION_STATEMENT = `
DELETE FROM pluggy_connections
WHERE
  id = $1
  AND revision = 0;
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

export const GET_BANK_BY_ITEM_ID_STATEMENT = `
SELECT *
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
  failing_since = CASE
    WHEN $5::boolean THEN COALESCE(failing_since, (now() AT TIME ZONE 'America/Sao_Paulo')::date)
  END,
  removed_at = NULL,
  updated_at = now()
WHERE
  id = $1
RETURNING *;
`;
