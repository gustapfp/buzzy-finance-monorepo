import type { Request } from "express";
import { personWithStartingSet } from "../categories/controller";
import { handleUnexpectedError } from "../utils";
import classificationRuleModel from "./model";
import type { RuleListResponse } from "./types";

export const listRulesController = async (request: Request, response: RuleListResponse) => {
  try {
    const userId = await personWithStartingSet(request);
    return response.status(200).json(await classificationRuleModel.listRules(userId));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
