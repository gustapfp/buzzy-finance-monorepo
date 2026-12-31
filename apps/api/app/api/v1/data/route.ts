import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { deleteMyDataController } from "./controller";

const dataRouter: Router = Router();

dataRouter.route("/data").delete(deleteMyDataController).all(catchNotAllowedMethods);

export default dataRouter;
