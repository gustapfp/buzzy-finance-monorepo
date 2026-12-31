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

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export const isSameUuid = (value: unknown, id: string): boolean =>
  typeof value === "string" && value.toLowerCase() === id;

// Postgres refuses a NUL in text.
export const collapseSpaces = (value: string): string =>
  value.normalize("NFC").replaceAll("\0", " ").trim().replace(/\s+/g, " ");

export const comparisonKey = (value: string): string =>
  collapseSpaces(
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, ""),
  );

// The minimum counts the comparison key: a text made only of accents would compare as empty.
export const textWithin = (value: unknown, min: number, max: number): string | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  const text = collapseSpaces(value);
  return [...comparisonKey(text)].length >= min && [...text].length <= max ? text : undefined;
};
