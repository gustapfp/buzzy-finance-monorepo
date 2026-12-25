import { Router } from "express";
import { catchNotAllowedMethods } from "../utils";
import { listNotificationsController, readNotificationController } from "./controller";

const notificationsRouter: Router = Router();

notificationsRouter.route("/notifications").get(listNotificationsController).all(catchNotAllowedMethods);
notificationsRouter.route("/notifications/:id").patch(readNotificationController).all(catchNotAllowedMethods);

export default notificationsRouter;
