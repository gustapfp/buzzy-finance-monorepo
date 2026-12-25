export const getSSLMode = (nodeEnv: string) => {
  const environment = {
    production: { rejectUnauthorized: false },
    staging: true,
    local: false,
  };
  return environment[nodeEnv as keyof typeof environment] || false;
};

export const getDBName = (nodeEnv: string): string => {
  const environment = {
    production: "",
    staging: "",
    local: "buzzy_finance_db_local",
  };
  return environment[nodeEnv as keyof typeof environment];
};

export const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

export const parseJsonRecord = (text: string): Record<string, unknown> => {
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return {};
  }
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);
