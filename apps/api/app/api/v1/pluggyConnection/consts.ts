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
