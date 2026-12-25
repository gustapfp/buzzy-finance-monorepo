import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import {
  addBankController,
  disconnectController,
  removeBankController,
  getPluggyConnectionController,
  savePluggyConnectionController,
} from "./controller";

const pluggyConnectionRouter: Router = Router();

pluggyConnectionRouter
  .route("/pluggy-connection")
  .get(getPluggyConnectionController)
  .put(savePluggyConnectionController)
  .delete(disconnectController)
  .all(catchNotAllowedMethods);
pluggyConnectionRouter.route("/pluggy-connection/items").post(addBankController).all(catchNotAllowedMethods);
pluggyConnectionRouter.route("/pluggy-connection/items/:id").delete(removeBankController).all(catchNotAllowedMethods);

export default pluggyConnectionRouter;
