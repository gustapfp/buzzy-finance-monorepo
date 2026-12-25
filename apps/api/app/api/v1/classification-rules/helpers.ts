import { ConflictError } from "infra/errors/ConflictError";
import { NotFoundError } from "infra/errors/NotFoundError";
import { textWithin } from "../categories/helpers";
import { RULE_TEXT_MAX_LENGTH, RULE_TEXT_MIN_LENGTH } from "./consts";
import type { ClassificationRule, RuleResponseBody } from "./types";

export const readRuleText = (value: unknown): string | undefined =>
  textWithin(value, RULE_TEXT_MIN_LENGTH, RULE_TEXT_MAX_LENGTH);

export const ruleNotFound = () =>
  new NotFoundError(null, "Regra não encontrada.", "Confira o endereço e tente de novo.");

export const ruleTextTaken = (cause: unknown) =>
  new ConflictError(
    cause,
    "Você já tem uma regra com esse texto.",
    "Edite a regra que já existe ou escolha outro texto.",
  );

export const toRuleBody = (rule: ClassificationRule): RuleResponseBody => ({
  id: rule.id,
  text: rule.text,
  category_id: rule.category_id,
  tag_id: rule.tag_id,
  created_at: rule.created_at.toISOString(),
  updated_at: rule.updated_at.toISOString(),
});
