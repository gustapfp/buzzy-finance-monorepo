import { DB } from "infra/database/database";
import { LIST_RULES_STATEMENT } from "./consts";
import { toRuleBody } from "./helpers";
import type { ClassificationRule, RuleResponseBody } from "./types";

const listRules = async (userId: string): Promise<RuleResponseBody[]> => {
  const result = await DB.query(LIST_RULES_STATEMENT, [userId]);
  const rules: ClassificationRule[] = result.rows;
  return rules.map(toRuleBody);
};

export const classificationRuleModel = {
  listRules,
};

export default classificationRuleModel;
