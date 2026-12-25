import type { Category, CategoryResponseBody, TagResponseBody } from "./types";

// Postgres refuses a NUL in text, so it counts as a blank.
export const collapseSpaces = (value: string): string => value.replaceAll("\0", " ").trim().replace(/\s+/g, " ");

export const comparisonKey = (value: string): string =>
  collapseSpaces(
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .normalize("NFC"),
  );

export const toCategoryBody = (category: Category, tags: TagResponseBody[]): CategoryResponseBody => ({
  id: category.id,
  name: category.name,
  kind: category.kind,
  archived_at: category.archived_at?.toISOString() ?? null,
  created_at: category.created_at.toISOString(),
  updated_at: category.updated_at.toISOString(),
  tags,
});
