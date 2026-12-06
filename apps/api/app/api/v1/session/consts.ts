export const GOOGLE_CALLBACK_PATH = "/api/auth/callback/google";

export const GOOGLE_STATE_MAX_AGE_SECONDS = 300;

export const GOOGLE_STATE_IS_FRESH_STATEMENT = `
SELECT created_at > now() - make_interval(secs => $2) AS fresh
FROM verification
WHERE
  identifier = $1
LIMIT
  1;
`;
