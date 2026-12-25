export const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
export const EMAIL_MAX_LENGTH = 80;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const INSERT_PENDING_INVITATION_STATEMENT = `
INSERT INTO users (username, email, email_verified, username_confirmed_at, permission)
VALUES ($1, $2, FALSE, NULL, '{}')
RETURNING username, email;
`;
