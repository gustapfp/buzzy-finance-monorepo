export const INSERT_NOTIFICATION_STATEMENT = `
INSERT INTO notifications (user_id, kind, subject, data)
VALUES ($1, $2, $3, $4)
ON CONFLICT (user_id, kind, subject, month) DO NOTHING;
`;

export const LIST_NOTIFICATIONS_STATEMENT = `
SELECT id, kind, subject, data, read_at, created_at
FROM notifications
WHERE
  user_id = $1
ORDER BY created_at DESC, id
LIMIT
  100;
`;

export const MARK_NOTIFICATION_READ_STATEMENT = `
UPDATE notifications
SET
  read_at = COALESCE(read_at, now()),
  updated_at = now()
WHERE
  id = $1
  AND user_id = $2
RETURNING id, kind, subject, data, read_at, created_at;
`;

export const DELETE_NOTIFICATIONS_OF_USER_STATEMENT = `
DELETE FROM notifications
WHERE
  user_id = $1;
`;
