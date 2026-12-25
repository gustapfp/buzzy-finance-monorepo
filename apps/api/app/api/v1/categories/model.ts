import { DB } from "infra/database/database";
import {
  COPY_STARTING_SET_STATEMENT,
  HAS_ANY_CATEGORY_STATEMENT,
  LIST_CATEGORIES_STATEMENT,
  STARTING_SET,
} from "./consts";
import { comparisonKey, toCategoryBody } from "./helpers";
import type { Category, CategoryResponseBody } from "./types";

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

export const categoryModel = {
  ensureStartingSet,
  listCategories,
};

export default categoryModel;
