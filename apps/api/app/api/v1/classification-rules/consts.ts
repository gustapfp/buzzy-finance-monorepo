export const LIST_RULES_STATEMENT = `
SELECT *
FROM classification_rules
WHERE
  user_id = $1
ORDER BY
  created_at DESC,
  id;
`;
