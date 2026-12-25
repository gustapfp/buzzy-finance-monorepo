import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { listCategoriesController } from "./controller";

const categoriesRouter: Router = Router();

categoriesRouter.route("/categories").get(listCategoriesController).all(catchNotAllowedMethods);

export default categoriesRouter;
