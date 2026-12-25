import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import {
  archiveCategoryController,
  createCategoryController,
  listCategoriesController,
  updateCategoryController,
} from "./controller";

const categoriesRouter: Router = Router();

categoriesRouter
  .route("/categories")
  .get(listCategoriesController)
  .post(createCategoryController)
  .all(catchNotAllowedMethods);
categoriesRouter
  .route("/categories/:id")
  .patch(updateCategoryController)
  .delete(archiveCategoryController)
  .all(catchNotAllowedMethods);

export default categoriesRouter;
