import { Router } from "express";

import { catchNotAllowedMethods } from "../utils";
import { googleLoginController, loginController, logoutController } from "./controller";

const usersRouter: Router = Router();

usersRouter.route("/session/login").post(loginController).all(catchNotAllowedMethods);
usersRouter.route("/session/login/google").get(googleLoginController).all(catchNotAllowedMethods);
usersRouter.route("/session/logout").delete(logoutController).all(catchNotAllowedMethods);

export default usersRouter;
