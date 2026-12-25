import type { Request } from "express";
import sessionModel from "../session/model";
import { handleUnexpectedError } from "../utils";
import categoryModel from "./model";
import type { CategoryListRequest, CategoryListResponse } from "./types";

export const personWithStartingSet = async (request: Request): Promise<string> => {
  const session = await sessionModel.validateUserSession(request);
  await categoryModel.ensureStartingSet(session.user.id);
  return session.user.id;
};

export const listCategoriesController = async (request: CategoryListRequest, response: CategoryListResponse) => {
  try {
    const userId = await personWithStartingSet(request);
    const categories = await categoryModel.listCategories(userId, request.query.archived === "include");
    return response.status(200).json(categories);
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
