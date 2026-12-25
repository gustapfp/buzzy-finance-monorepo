import type { Request, Response } from "express";
import { personWithStartingSet } from "../categories/controller";
import type { RecordDeleteRequest } from "../categories/types";
import { handleUnexpectedError } from "../utils";
import classificationRuleModel from "./model";
import type { RuleCreateRequest, RuleListResponse, RuleResponse, RuleUpdateRequest } from "./types";

export const listRulesController = async (request: Request, response: RuleListResponse) => {
  try {
    const userId = await personWithStartingSet(request);
    return response.status(200).json(await classificationRuleModel.listRules(userId));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const createRuleController = async (request: RuleCreateRequest, response: RuleResponse) => {
  try {
    const userId = await personWithStartingSet(request);
    return response.status(201).json(await classificationRuleModel.createRule(userId, request.body));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const updateRuleController = async (request: RuleUpdateRequest, response: RuleResponse) => {
  try {
    const userId = await personWithStartingSet(request);
    return response.status(200).json(await classificationRuleModel.updateRule(userId, request.params.id, request.body));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const deleteRuleController = async (request: RecordDeleteRequest, response: Response) => {
  try {
    const userId = await personWithStartingSet(request);
    await classificationRuleModel.deleteRule(userId, request.params.id);
    return response.status(204).end();
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
