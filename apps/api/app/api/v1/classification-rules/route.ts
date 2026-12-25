import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { createRuleController, deleteRuleController, listRulesController, updateRuleController } from "./controller";

const classificationRulesRouter: Router = Router();

classificationRulesRouter
  .route("/classification-rules")
  .get(listRulesController)
  .post(createRuleController)
  .all(catchNotAllowedMethods);
classificationRulesRouter
  .route("/classification-rules/:id")
  .patch(updateRuleController)
  .delete(deleteRuleController)
  .all(catchNotAllowedMethods);

export default classificationRulesRouter;
