import { ArchivedNameConflictError } from "infra/errors/ArchivedNameConflictError";
import { ConflictError } from "infra/errors/ConflictError";
import { NotFoundError } from "infra/errors/NotFoundError";
import { CATEGORY_KINDS } from "./consts";
import type { Category, CategoryKind, CategoryResponseBody, NameHolder, TagResponseBody } from "./types";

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

// The text as it is stored, or undefined when it is not a text of `min` to `max` characters. The minimum counts the
// comparison key, so a text made only of accents does not pass and then compare as empty.
export const textWithin = (value: unknown, min: number, max: number): string | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  const text = collapseSpaces(value);
  return [...comparisonKey(text)].length >= min && [...text].length <= max ? text : undefined;
};

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export const isCategoryKind = (value: unknown): value is CategoryKind => CATEGORY_KINDS.some((kind) => kind === value);

export const categoryNotFound = () =>
  new NotFoundError(null, "Categoria não encontrada.", "Confira o endereço e tente de novo.");

export const categoryNameTaken = (cause: unknown, holder: NameHolder | undefined) =>
  holder?.archived_at
    ? new ArchivedNameConflictError(
        cause,
        "Uma categoria arquivada já usa esse nome.",
        "Restaure a categoria arquivada ou escolha outro nome.",
      )
    : new ConflictError(cause, "Você já tem uma categoria com esse nome.", "Escolha outro nome.");

export const kindIsFixed = () =>
  new ConflictError(
    null,
    "O tipo de uma categoria não pode mudar.",
    "Crie outra categoria com o tipo de que você precisa.",
  );

export const transferCategoryIsKept = () =>
  new ConflictError(
    null,
    "As categorias de transferência do Buzzy não podem ser arquivadas.",
    "Se quiser, mude o nome da categoria.",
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
