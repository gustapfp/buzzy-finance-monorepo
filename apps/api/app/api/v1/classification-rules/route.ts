import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { listRulesController } from "./controller";

const classificationRulesRouter: Router = Router();

classificationRulesRouter.route("/classification-rules").get(listRulesController).all(catchNotAllowedMethods);

export default classificationRulesRouter;
