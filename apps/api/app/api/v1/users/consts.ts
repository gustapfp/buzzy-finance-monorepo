export const USERNAME_MAX_LENGTH = 30;
export const EMPTY_LOCAL_PART_USERNAME = "user";

export const GET_USER_BY_USERNAME_STATEMENT = `
SELECT *
FROM users
WHERE
  LOWER(username) = LOWER($1)
LIMIT
  1;
`;

export const GET_USER_BY_ID_STATEMENT = `
SELECT *
FROM users
WHERE
  id = $1
LIMIT
  1;
`;

export const GET_USER_BY_EMAIL_STATEMENT = `
SELECT *
FROM users
WHERE
  LOWER(email) = LOWER($1)
LIMIT
  1;
`;

export const UPDATE_USER_STATEMENT = `
UPDATE users
SET
  username = $2,
  updated_at = timezone('utc', now())
WHERE
  id = $1
RETURNING *;
`;

export const UPDATE_ACCOUNT_PASSWORD_STATEMENT = `
UPDATE account
SET
  password = $2,
  updated_at = timezone('utc', now())
WHERE
  user_id = $1
  AND provider_id = 'credential';
`;

export const DELETE_OTHER_SESSIONS_STATEMENT = `
DELETE FROM session
WHERE
  user_id = $1
  AND token <> $2;
`;

export const ADD_USER_PERMISSION_STATEMENT = `
UPDATE users
SET
  permission = array_append(permission, $2),
  updated_at = timezone('utc', now())
WHERE
  username = $1
  AND NOT ($2 = ANY(permission))
RETURNING *;
`;

export const REMOVE_USER_PERMISSION_STATEMENT = `
UPDATE users
SET
  permission = array_remove(permission, $2),
  updated_at = timezone('utc', now())
WHERE
  username = $1
  AND $2 = ANY(permission)
RETURNING *;
`;

export const SET_USER_PERMISSIONS_STATEMENT = `
UPDATE users
SET
  permission = $2,
  updated_at = timezone('utc', now())
WHERE
  username = $1
RETURNING *;
`;

export const GET_GOOGLE_ACCOUNT_BY_USER_ID_STATEMENT = `
SELECT account_id
FROM account
WHERE
  user_id = $1
  AND provider_id = 'google'
LIMIT
  1;
`;

export const DELETE_CREDENTIAL_ACCOUNT_STATEMENT = `
DELETE FROM account
WHERE
  user_id = $1
  AND provider_id = 'credential';
`;

export const TAKE_OVER_UNACTIVATED_USER_STATEMENT = `
UPDATE users
SET
  email_verified = TRUE,
  username_confirmed_at = NULL,
  permission = CASE WHEN cardinality(permission) = 0 THEN $2::text[] ELSE permission END,
  updated_at = timezone('utc', now())
WHERE
  id = $1
  AND email_verified = FALSE
RETURNING *;
`;

export const GRANT_PERMISSIONS_IF_EMPTY_STATEMENT = `
UPDATE users
SET
  permission = $2::text[],
  updated_at = timezone('utc', now())
WHERE
  id = $1
  AND cardinality(permission) = 0;
`;

export const GET_OTHER_USER_WITH_USERNAME_STATEMENT = `
SELECT id
FROM users
WHERE
  LOWER(username) = LOWER($1)
  AND id <> $2
LIMIT
  1;
`;

export const CONFIRM_USERNAME_STATEMENT = `
UPDATE users
SET
  username = $2,
  username_confirmed_at = timezone('utc', now()),
  updated_at = timezone('utc', now())
WHERE
  id = $1
  AND username_confirmed_at IS NULL
RETURNING *;
`;

export const LOCK_USER_BY_EMAIL_STATEMENT = `
SELECT *
FROM users
WHERE
  LOWER(email) = LOWER($1)
LIMIT
  1
FOR UPDATE;
`;

export const GET_ANY_ACCOUNT_BY_USER_ID_STATEMENT = `
SELECT id
FROM account
WHERE
  user_id = $1
LIMIT
  1;
`;

export const COMPLETE_INVITATION_STATEMENT = `
UPDATE users
SET
  username = $2,
  username_confirmed_at = timezone('utc', now()),
  updated_at = timezone('utc', now())
WHERE
  id = $1
  AND email_verified = FALSE
RETURNING *;
`;

export const INSERT_CREDENTIAL_ACCOUNT_STATEMENT = `
INSERT INTO account (account_id, provider_id, user_id, password)
VALUES ($1, 'credential', $2, $3);
`;
