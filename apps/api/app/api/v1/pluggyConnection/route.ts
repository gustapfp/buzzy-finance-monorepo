import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { getPluggyConnectionController, savePluggyConnectionController } from "./controller";

const pluggyConnectionRouter: Router = Router();

pluggyConnectionRouter
  .route("/pluggy-connection")
  .get(getPluggyConnectionController)
  .put(savePluggyConnectionController)
  .all(catchNotAllowedMethods);

export default pluggyConnectionRouter;
