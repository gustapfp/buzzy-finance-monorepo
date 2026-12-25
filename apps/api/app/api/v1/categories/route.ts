import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import {
  archiveCategoryController,
  archiveTagController,
  createCategoryController,
  createTagController,
  listCategoriesController,
  updateCategoryController,
  updateTagController,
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
categoriesRouter.route("/categories/:id/tags").post(createTagController).all(catchNotAllowedMethods);
categoriesRouter.route("/tags/:id").patch(updateTagController).delete(archiveTagController).all(catchNotAllowedMethods);

export default categoriesRouter;
