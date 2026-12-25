import { ArchivedNameConflictError } from "infra/errors/ArchivedNameConflictError";
import { ConflictError } from "infra/errors/ConflictError";
import { NotFoundError } from "infra/errors/NotFoundError";
import { CATEGORY_KINDS, NAME_MAX_LENGTH } from "./consts";
import type {
  Category,
  CategoryKind,
  CategoryResponseBody,
  NamedRecord,
  NamedRecordUpdate,
  NamedRecordUpdateRequestBody,
  NameHolder,
  Tag,
  TagResponseBody,
} from "./types";

// Postgres refuses a NUL in text, so it counts as a blank. Some systems send "ã" as two characters; composed, it is one.
export const collapseSpaces = (value: string): string =>
  value.normalize("NFC").replaceAll("\0", " ").trim().replace(/\s+/g, " ");

export const comparisonKey = (value: string): string =>
  collapseSpaces(
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, ""),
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

export const readName = (value: unknown): string | undefined => textWithin(value, 1, NAME_MAX_LENGTH);

export const readUpdate = (body: NamedRecordUpdateRequestBody, current: NamedRecord): NamedRecordUpdate => {
  const name = body.name === undefined ? current.name : readName(body.name);
  const invalidFields = name === undefined ? ["name"] : [];
  if (body.archived !== undefined && body.archived !== false) {
    invalidFields.push("archived");
  }
  return {
    name: name ?? current.name,
    isRenamed: name !== current.name,
    isRestored: body.archived === false && current.archived_at !== null,
    invalidFields,
  };
};

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

export const isSameUuid = (value: unknown, id: string): boolean =>
  typeof value === "string" && value.toLowerCase() === id;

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

export const tagNotFound = () =>
  new NotFoundError(null, "Etiqueta não encontrada.", "Confira o endereço e tente de novo.");

export const tagNameTaken = (cause: unknown, holder: NameHolder | undefined) =>
  holder?.archived_at
    ? new ArchivedNameConflictError(
        cause,
        "Uma etiqueta arquivada dessa categoria já usa esse nome.",
        "Restaure a etiqueta arquivada ou escolha outro nome.",
      )
    : new ConflictError(cause, "Essa categoria já tem uma etiqueta com esse nome.", "Escolha outro nome.");

export const tagCategoryIsFixed = () =>
  new ConflictError(
    null,
    "Uma etiqueta não pode mudar de categoria.",
    "Crie outra etiqueta na categoria que você quer usar.",
  );

export const categoryIsArchived = () =>
  new ConflictError(
    null,
    "Essa categoria está arquivada e não recebe etiquetas novas.",
    "Restaure a categoria e tente de novo.",
  );

export const toTagBody = (tag: Tag): TagResponseBody => ({
  id: tag.id,
  category_id: tag.category_id,
  name: tag.name,
  archived_at: tag.archived_at?.toISOString() ?? null,
  created_at: tag.created_at.toISOString(),
  updated_at: tag.updated_at.toISOString(),
});

export const toCategoryBody = (category: Category, tags: Tag[]): CategoryResponseBody => ({
  id: category.id,
  name: category.name,
  kind: category.kind,
  archived_at: category.archived_at?.toISOString() ?? null,
  created_at: category.created_at.toISOString(),
  updated_at: category.updated_at.toISOString(),
  tags: tags.filter((tag) => tag.category_id === category.id).map(toTagBody),
});
