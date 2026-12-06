export const GOOGLE_STATE_MAX_AGE_SECONDS = 300;

export const GOOGLE_STATE_IS_FRESH_STATEMENT = `
SELECT created_at > timezone('utc', now()) - make_interval(secs => $2) AS fresh
FROM verification
WHERE
  identifier = $1
LIMIT
  1;
`;
