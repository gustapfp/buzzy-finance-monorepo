import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { addBankController, getPluggyConnectionController, savePluggyConnectionController } from "./controller";

const pluggyConnectionRouter: Router = Router();

pluggyConnectionRouter
  .route("/pluggy-connection")
  .get(getPluggyConnectionController)
  .put(savePluggyConnectionController)
  .all(catchNotAllowedMethods);
pluggyConnectionRouter.route("/pluggy-connection/items").post(addBankController).all(catchNotAllowedMethods);

export default pluggyConnectionRouter;
