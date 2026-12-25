import type { ClientBase } from "pg";
import { DB } from "infra/database/database";
import { inTransaction } from "infra/database/transaction";
import { uniqueViolationOf } from "infra/database/uniqueViolation";
import { InvalidFieldsError } from "infra/errors/InvalidFieldsError";
import {
  ARCHIVE_CATEGORY_STATEMENT,
  ARCHIVE_TAG_STATEMENT,
  COPY_STARTING_SET_STATEMENT,
  DELETE_ALL_CATEGORIES_STATEMENT,
  DELETE_ALL_RULES_STATEMENT,
  GET_ACTIVE_CATEGORY_BY_ORIGIN_KEY_STATEMENT,
  GET_CATEGORY_NAME_HOLDER_STATEMENT,
  GET_CATEGORY_STATEMENT,
  GET_TAG_NAME_HOLDER_STATEMENT,
  GET_TAG_STATEMENT,
  HAS_ANY_CATEGORY_STATEMENT,
  INSERT_CATEGORY_STATEMENT,
  INSERT_TAG_STATEMENT,
  LIST_CATEGORIES_STATEMENT,
  LIST_TAGS_STATEMENT,
  LOCK_SET_FOR_ADDING_STATEMENT,
  LOCK_SET_FOR_ERASING_STATEMENT,
  STARTING_SET,
  UPDATE_CATEGORY_STATEMENT,
  UPDATE_TAG_STATEMENT,
} from "./consts";
import {
  categoryIsArchived,
  categoryNameTaken,
  categoryNotFound,
  comparisonKey,
  isCategoryKind,
  isSameUuid,
  isUuid,
  kindIsFixed,
  readName,
  readUpdate,
  tagCategoryIsFixed,
  tagNameTaken,
  tagNotFound,
  toCategoryBody,
  toTagBody,
  transferCategoryIsKept,
} from "./helpers";
import type {
  Category,
  CategoryCreateRequestBody,
  CategoryResponseBody,
  CategoryUpdateRequestBody,
  NameClaim,
  NamedRecordUpdate,
  OriginCategory,
  Tag,
  TagCreateRequestBody,
  TagResponseBody,
  TagUpdateRequestBody,
} from "./types";

// The check runs after the lock, so it sees what an erase that held it left behind.
const copyStartingSetIfMissing = async (userId: string, client: ClientBase): Promise<void> => {
  await client.query(LOCK_SET_FOR_ADDING_STATEMENT, [userId]);
  const existing = await client.query(HAS_ANY_CATEGORY_STATEMENT, [userId]);
  if (existing.rows.length > 0) {
    return;
  }
  await client.query(COPY_STARTING_SET_STATEMENT, [
    userId,
    STARTING_SET.map((entry) => entry.key),
    STARTING_SET.map((entry) => entry.name),
    STARTING_SET.map((entry) => comparisonKey(entry.name)),
    STARTING_SET.map((entry) => entry.kind),
  ]);
};

const ensureStartingSet = async (userId: string): Promise<void> => {
  const existing = await DB.query(HAS_ANY_CATEGORY_STATEMENT, [userId]);
  if (existing.rows.length === 0) {
    await inTransaction((client) => copyStartingSetIfMissing(userId, client));
  }
};

const listTags = async (userId: string, includeArchived: boolean): Promise<Tag[]> =>
  (await DB.query(LIST_TAGS_STATEMENT, [userId, includeArchived])).rows;

const listCategories = async (userId: string, includeArchived: boolean): Promise<CategoryResponseBody[]> => {
  const result = await DB.query(LIST_CATEGORIES_STATEMENT, [userId, includeArchived]);
  const categories: Category[] = result.rows;
  const tags = await listTags(userId, includeArchived);
  return categories.map((category) => toCategoryBody(category, tags));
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
  const name = readName(body?.name);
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
    write: () =>
      inTransaction(async (client) => {
        await copyStartingSetIfMissing(userId, client);
        return await client.query(INSERT_CATEGORY_STATEMENT, [userId, name, nameKey, kind]);
      }),
  });
  return toCategoryBody(result.rows[0], []);
};

const updateValues = (id: string, userId: string, { name, isRenamed, isRestored }: NamedRecordUpdate): unknown[] => [
  id,
  userId,
  isRenamed ? name : null,
  isRenamed ? comparisonKey(name) : null,
  isRestored,
];

const updateCategory = async (
  userId: string,
  id: string,
  body: CategoryUpdateRequestBody = {},
): Promise<CategoryResponseBody> => {
  const current = await findCategory(userId, id);
  const update = readUpdate(body, current);
  if (body.kind !== undefined && !isCategoryKind(body.kind)) {
    update.invalidFields.push("kind");
  }
  if (update.invalidFields.length > 0) {
    throw new InvalidFieldsError(null, update.invalidFields);
  }
  if (body.kind !== undefined && body.kind !== current.kind) {
    throw kindIsFixed();
  }
  const tags = await listTags(userId, false);
  if (!update.isRenamed && !update.isRestored) {
    return toCategoryBody(current, tags);
  }
  const result = await claimName({
    holderStatement: GET_CATEGORY_NAME_HOLDER_STATEMENT,
    holderValues: [userId, comparisonKey(update.name), id],
    taken: categoryNameTaken,
    write: () => DB.query(UPDATE_CATEGORY_STATEMENT, updateValues(id, userId, update)),
  });
  const updated: Category | undefined = result.rows[0];
  if (!updated) {
    throw categoryNotFound();
  }
  return toCategoryBody(updated, tags);
};

const archiveCategory = async (userId: string, id: string): Promise<void> => {
  const category = await findCategory(userId, id);
  if (category.kind === "transfer" && category.origin_key !== null) {
    throw transferCategoryIsKept();
  }
  await DB.query(ARCHIVE_CATEGORY_STATEMENT, [id, userId]);
};

const findTag = async (userId: string, id: string): Promise<Tag> => {
  const result = isUuid(id) ? await DB.query(GET_TAG_STATEMENT, [id, userId]) : undefined;
  const tag: Tag | undefined = result?.rows[0];
  if (!tag) {
    throw tagNotFound();
  }
  return tag;
};

const createTag = async (
  userId: string,
  categoryId: string,
  body: TagCreateRequestBody | undefined,
): Promise<TagResponseBody> => {
  const category = await findCategory(userId, categoryId);
  const name = readName(body?.name);
  if (name === undefined) {
    throw new InvalidFieldsError(null, ["name"]);
  }
  if (category.archived_at !== null) {
    throw categoryIsArchived();
  }
  const nameKey = comparisonKey(name);
  const result = await claimName({
    holderStatement: GET_TAG_NAME_HOLDER_STATEMENT,
    holderValues: [category.id, nameKey, null],
    taken: tagNameTaken,
    write: () => DB.query(INSERT_TAG_STATEMENT, [category.id, userId, name, nameKey]),
  });
  const tag: Tag | undefined = result.rows[0];
  if (!tag) {
    await findCategory(userId, category.id);
    throw categoryIsArchived();
  }
  return toTagBody(tag);
};

const updateTag = async (userId: string, id: string, body: TagUpdateRequestBody = {}): Promise<TagResponseBody> => {
  const current = await findTag(userId, id);
  const update = readUpdate(body, current);
  if (update.invalidFields.length > 0) {
    throw new InvalidFieldsError(null, update.invalidFields);
  }
  if (body.category_id !== undefined && !isSameUuid(body.category_id, current.category_id)) {
    throw tagCategoryIsFixed();
  }
  if (!update.isRenamed && !update.isRestored) {
    return toTagBody(current);
  }
  const result = await claimName({
    holderStatement: GET_TAG_NAME_HOLDER_STATEMENT,
    holderValues: [current.category_id, comparisonKey(update.name), id],
    taken: tagNameTaken,
    write: () => DB.query(UPDATE_TAG_STATEMENT, updateValues(id, userId, update)),
  });
  const updated: Tag | undefined = result.rows[0];
  if (!updated) {
    throw tagNotFound();
  }
  return toTagBody(updated);
};

const archiveTag = async (userId: string, id: string): Promise<void> => {
  await findTag(userId, id);
  await DB.query(ARCHIVE_TAG_STATEMENT, [id, userId]);
};

const findActiveByOriginKey = async (userId: string, originKey: string): Promise<OriginCategory | null> => {
  await ensureStartingSet(userId);
  const result = await DB.query(GET_ACTIVE_CATEGORY_BY_ORIGIN_KEY_STATEMENT, [userId, originKey]);
  return result.rows[0] ? { category_id: result.rows[0].id } : null;
};

// After the lock, rules go first, the order in which an edit of a rule takes its locks, so the two cannot wait for
// each other. The etiquetas go with their categories, by the foreign key's cascade.
const deleteAllOfUser = async (userId: string, client: ClientBase): Promise<void> => {
  await client.query(LOCK_SET_FOR_ERASING_STATEMENT, [userId]);
  await client.query(DELETE_ALL_RULES_STATEMENT, [userId]);
  await client.query(DELETE_ALL_CATEGORIES_STATEMENT, [userId]);
};

export const categoryModel = {
  ensureStartingSet,
  listCategories,
  createCategory,
  updateCategory,
  archiveCategory,
  createTag,
  updateTag,
  archiveTag,
  findActiveByOriginKey,
  deleteAllOfUser,
};

export default categoryModel;
