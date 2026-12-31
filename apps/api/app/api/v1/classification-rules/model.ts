import type { PoolClient } from "pg";
import { DB } from "infra/database/database";
import { inTransaction } from "infra/database/transaction";
import { uniqueViolationOf } from "infra/database/uniqueViolation";
import { InvalidFieldsError } from "infra/errors/InvalidFieldsError";
import { LOCK_SET_FOR_ADDING_STATEMENT } from "../categories/consts";
import { comparisonKey, isUuid } from "../categories/helpers";
import categoryModel from "../categories/model";
import {
  DELETE_RULE_STATEMENT,
  INSERT_RULE_STATEMENT,
  LIST_RULES_STATEMENT,
  LOCK_ACTIVE_CATEGORY_STATEMENT,
  LOCK_ACTIVE_TAG_STATEMENT,
  LOCK_RULE_STATEMENT,
  MATCH_RULE_STATEMENT,
  UPDATE_RULE_STATEMENT,
} from "./consts";
import { readRuleText, ruleNotFound, ruleTextTaken, toRuleBody } from "./helpers";
import type { ClassificationRule, RuleMatch, RuleRequestBody, RuleResponseBody } from "./types";

const listRules = async (userId: string): Promise<RuleResponseBody[]> => {
  const result = await DB.query(LIST_RULES_STATEMENT, [userId]);
  const rules: ClassificationRule[] = result.rows;
  return rules.map(toRuleBody);
};

// Locks the pair until the rule is written, so neither is archived in between.
const invalidPairFields = async (
  client: PoolClient,
  userId: string,
  categoryId: unknown,
  tagId: unknown,
): Promise<string[]> => {
  const category = isUuid(categoryId)
    ? await client.query(LOCK_ACTIVE_CATEGORY_STATEMENT, [categoryId, userId])
    : undefined;
  if (!category || category.rows.length === 0) {
    return ["category_id"];
  }
  if (tagId === null) {
    return [];
  }
  const tag = isUuid(tagId) ? await client.query(LOCK_ACTIVE_TAG_STATEMENT, [tagId, categoryId]) : undefined;
  return tag && tag.rows.length > 0 ? [] : ["tag_id"];
};

// The person's lock comes first: a write and an erase that each held rows the other needs would wait for each other.
const writeRule = async (
  userId: string,
  write: (client: PoolClient) => Promise<ClassificationRule>,
): Promise<RuleResponseBody> => {
  try {
    const rule = await inTransaction(async (client) => {
      await client.query(LOCK_SET_FOR_ADDING_STATEMENT, [userId]);
      return await write(client);
    });
    return toRuleBody(rule);
  } catch (err) {
    throw uniqueViolationOf(err) === undefined ? err : ruleTextTaken(err);
  }
};

const createRule = async (userId: string, body: RuleRequestBody = {}): Promise<RuleResponseBody> =>
  await writeRule(userId, async (client) => {
    const text = readRuleText(body.text);
    const tagId = body.tag_id ?? null;
    const pairFields = await invalidPairFields(client, userId, body.category_id, tagId);
    if (text === undefined || pairFields.length > 0) {
      throw new InvalidFieldsError(null, [...(text === undefined ? ["text"] : []), ...pairFields]);
    }
    const values = [userId, text, comparisonKey(text), body.category_id, tagId];
    return (await client.query(INSERT_RULE_STATEMENT, values)).rows[0];
  });

const updateRule = async (userId: string, id: string, body: RuleRequestBody = {}): Promise<RuleResponseBody> =>
  await writeRule(userId, async (client) => {
    const locked = isUuid(id) ? await client.query(LOCK_RULE_STATEMENT, [id, userId]) : undefined;
    const current: ClassificationRule | undefined = locked?.rows[0];
    if (!current) {
      throw ruleNotFound();
    }
    const text = body.text === undefined ? current.text : readRuleText(body.text);
    const categoryId = body.category_id === undefined ? current.category_id : body.category_id;
    const tagId = body.tag_id === undefined ? current.tag_id : body.tag_id;
    const isPairSent = body.category_id !== undefined || body.tag_id !== undefined;
    const pairFields = isPairSent ? await invalidPairFields(client, userId, categoryId, tagId) : [];
    if (text === undefined || pairFields.length > 0) {
      throw new InvalidFieldsError(null, [...(text === undefined ? ["text"] : []), ...pairFields]);
    }
    if (text === current.text && categoryId === current.category_id && tagId === current.tag_id) {
      return current;
    }
    const values = [id, text, comparisonKey(text), categoryId, tagId];
    return (await client.query(UPDATE_RULE_STATEMENT, values)).rows[0];
  });

const deleteRule = async (userId: string, id: string): Promise<void> => {
  const deleted = isUuid(id) ? await DB.query(DELETE_RULE_STATEMENT, [id, userId]) : undefined;
  if (!deleted || deleted.rows.length === 0) {
    throw ruleNotFound();
  }
};

const matchRule = async (userId: string, description: string): Promise<RuleMatch | null> => {
  await categoryModel.ensureStartingSet(userId);
  const result = await DB.query(MATCH_RULE_STATEMENT, [userId, comparisonKey(description)]);
  return result.rows[0] ?? null;
};

export const classificationRuleModel = {
  listRules,
  createRule,
  updateRule,
  deleteRule,
  matchRule,
};

export default classificationRuleModel;
