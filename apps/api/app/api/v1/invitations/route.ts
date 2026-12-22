import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { createInvitationController, refuseUnlessDirect } from "./controller";

const invitationsRouter: Router = Router();

invitationsRouter
  .route("/invitations")
  .all(refuseUnlessDirect)
  .post(createInvitationController)
  .all(catchNotAllowedMethods);

export default invitationsRouter;
