import type { Request, Response } from "express";
import sessionModel from "../session/model";
import { handleUnexpectedError } from "../utils";
import categoryModel from "./model";
import type {
  CategoryCreateRequest,
  CategoryListRequest,
  CategoryListResponse,
  CategoryResponse,
  CategoryUpdateRequest,
  RecordDeleteRequest,
} from "./types";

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

export const createCategoryController = async (request: CategoryCreateRequest, response: CategoryResponse) => {
  try {
    const userId = await personWithStartingSet(request);
    return response.status(201).json(await categoryModel.createCategory(userId, request.body));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const updateCategoryController = async (request: CategoryUpdateRequest, response: CategoryResponse) => {
  try {
    const userId = await personWithStartingSet(request);
    return response.status(200).json(await categoryModel.updateCategory(userId, request.params.id, request.body));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const archiveCategoryController = async (request: RecordDeleteRequest, response: Response) => {
  try {
    const userId = await personWithStartingSet(request);
    await categoryModel.archiveCategory(userId, request.params.id);
    return response.status(204).end();
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
