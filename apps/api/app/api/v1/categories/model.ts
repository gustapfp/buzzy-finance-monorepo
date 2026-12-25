import { DB } from "infra/database/database";
import { uniqueViolationOf } from "infra/database/uniqueViolation";
import { InvalidFieldsError } from "infra/errors/InvalidFieldsError";
import {
  ARCHIVE_CATEGORY_STATEMENT,
  COPY_STARTING_SET_STATEMENT,
  GET_ACTIVE_CATEGORY_BY_ORIGIN_KEY_STATEMENT,
  GET_CATEGORY_NAME_HOLDER_STATEMENT,
  GET_CATEGORY_STATEMENT,
  HAS_ANY_CATEGORY_STATEMENT,
  INSERT_CATEGORY_STATEMENT,
  LIST_CATEGORIES_STATEMENT,
  NAME_MAX_LENGTH,
  STARTING_SET,
  UPDATE_CATEGORY_STATEMENT,
} from "./consts";
import {
  categoryNameTaken,
  categoryNotFound,
  comparisonKey,
  isCategoryKind,
  isUuid,
  kindIsFixed,
  textWithin,
  toCategoryBody,
  transferCategoryIsKept,
} from "./helpers";
import type {
  Category,
  CategoryCreateRequestBody,
  CategoryResponseBody,
  CategoryUpdateRequestBody,
  NameClaim,
  OriginCategory,
} from "./types";

// One INSERT, so the set arrives whole or not at all; of two copies at once, the second waits and adds nothing.
const ensureStartingSet = async (userId: string): Promise<void> => {
  const existing = await DB.query(HAS_ANY_CATEGORY_STATEMENT, [userId]);
  if (existing.rows.length > 0) {
    return;
  }
  await DB.query(COPY_STARTING_SET_STATEMENT, [
    userId,
    STARTING_SET.map((entry) => entry.key),
    STARTING_SET.map((entry) => entry.name),
    STARTING_SET.map((entry) => comparisonKey(entry.name)),
    STARTING_SET.map((entry) => entry.kind),
  ]);
};

const listCategories = async (userId: string, includeArchived: boolean): Promise<CategoryResponseBody[]> => {
  const result = await DB.query(LIST_CATEGORIES_STATEMENT, [userId, includeArchived]);
  const categories: Category[] = result.rows;
  return categories.map((category) => toCategoryBody(category, []));
};

const findCategory = async (userId: string, id: string): Promise<Category> => {
  const result = isUuid(id) ? await DB.query(GET_CATEGORY_STATEMENT, [id, userId]) : undefined;
  const category: Category | undefined = result?.rows[0];
  if (!category) {
    throw categoryNotFound();
  }
  return category;
};

const claimName = async ({ holderStatement, holderValues, taken, write }: NameClaim) => {
  const holder = await DB.query(holderStatement, holderValues);
  if (holder.rows.length > 0) {
    throw taken(null, holder.rows[0]);
  }
  try {
    return await write();
  } catch (err) {
    if (uniqueViolationOf(err) === undefined) {
      throw err;
    }
    const winner = await DB.query(holderStatement, holderValues);
    throw taken(err, winner.rows[0]);
  }
};

const createCategory = async (
  userId: string,
  body: CategoryCreateRequestBody | undefined,
): Promise<CategoryResponseBody> => {
  const name = textWithin(body?.name, 1, NAME_MAX_LENGTH);
  const kind = body?.kind;
  if (name === undefined || !isCategoryKind(kind)) {
    throw new InvalidFieldsError(null, [
      ...(name === undefined ? ["name"] : []),
      ...(isCategoryKind(kind) ? [] : ["kind"]),
    ]);
  }
  const nameKey = comparisonKey(name);
  const result = await claimName({
    holderStatement: GET_CATEGORY_NAME_HOLDER_STATEMENT,
    holderValues: [userId, nameKey, null],
    taken: categoryNameTaken,
    write: () => DB.query(INSERT_CATEGORY_STATEMENT, [userId, name, nameKey, kind]),
  });
  return toCategoryBody(result.rows[0], []);
};

const updateCategory = async (
  userId: string,
  id: string,
  body: CategoryUpdateRequestBody = {},
): Promise<CategoryResponseBody> => {
  const current = await findCategory(userId, id);
  const name = body.name === undefined ? current.name : textWithin(body.name, 1, NAME_MAX_LENGTH);
  const kindIsUnknown = body.kind !== undefined && !isCategoryKind(body.kind);
  const archivedIsInvalid = body.archived !== undefined && body.archived !== false;
  if (name === undefined || kindIsUnknown || archivedIsInvalid) {
    throw new InvalidFieldsError(null, [
      ...(name === undefined ? ["name"] : []),
      ...(kindIsUnknown ? ["kind"] : []),
      ...(archivedIsInvalid ? ["archived"] : []),
    ]);
  }
  if (body.kind !== undefined && body.kind !== current.kind) {
    throw kindIsFixed();
  }
  const isRenamed = name !== current.name;
  const isRestored = body.archived === false && current.archived_at !== null;
  if (!isRenamed && !isRestored) {
    return toCategoryBody(current, []);
  }
  const nameKey = comparisonKey(name);
  const result = await claimName({
    holderStatement: GET_CATEGORY_NAME_HOLDER_STATEMENT,
    holderValues: [userId, nameKey, id],
    taken: categoryNameTaken,
    write: () =>
      DB.query(UPDATE_CATEGORY_STATEMENT, [
        id,
        userId,
        isRenamed ? name : null,
        isRenamed ? nameKey : null,
        isRestored,
      ]),
  });
  const updated: Category | undefined = result.rows[0];
  if (!updated) {
    throw categoryNotFound();
  }
  return toCategoryBody(updated, []);
};

const archiveCategory = async (userId: string, id: string): Promise<void> => {
  const category = await findCategory(userId, id);
  if (category.kind === "transfer" && category.origin_key !== null) {
    throw transferCategoryIsKept();
  }
  await DB.query(ARCHIVE_CATEGORY_STATEMENT, [id, userId]);
};

const findActiveByOriginKey = async (userId: string, originKey: string): Promise<OriginCategory | null> => {
  await ensureStartingSet(userId);
  const result = await DB.query(GET_ACTIVE_CATEGORY_BY_ORIGIN_KEY_STATEMENT, [userId, originKey]);
  return result.rows[0] ? { category_id: result.rows[0].id } : null;
};

export const categoryModel = {
  ensureStartingSet,
  listCategories,
  createCategory,
  updateCategory,
  archiveCategory,
  findActiveByOriginKey,
};

export default categoryModel;
