export const INSERT_PENDING_INVITATION_STATEMENT = `
INSERT INTO users (username, email, email_verified, username_confirmed_at, permission)
VALUES ($1, $2, FALSE, NULL, '{}')
RETURNING username, email;
`;
