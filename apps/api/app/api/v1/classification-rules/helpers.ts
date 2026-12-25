import type { ClassificationRule, RuleResponseBody } from "./types";

export const toRuleBody = (rule: ClassificationRule): RuleResponseBody => ({
  id: rule.id,
  text: rule.text,
  category_id: rule.category_id,
  tag_id: rule.tag_id,
  created_at: rule.created_at.toISOString(),
  updated_at: rule.updated_at.toISOString(),
});
