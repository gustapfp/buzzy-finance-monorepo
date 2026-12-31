import { Router } from "express";
import statusRouter from "./status/route";
import migrationsRouter from "./migrations/route";
import usersRouter from "./users/route";
import sessionRouter from "./session/route";
import invitationsRouter from "./invitations/route";
import categoriesRouter from "./categories/route";
import classificationRulesRouter from "./classification-rules/route";
import dataRouter from "./data/route";
import notificationsRouter from "./notifications/route";
import pluggyConnectionRouter from "./pluggyConnection/route";

const V1: Router = Router();

V1.use(statusRouter, migrationsRouter, usersRouter, sessionRouter, invitationsRouter);
V1.use(categoriesRouter, classificationRulesRouter);
V1.use(pluggyConnectionRouter, notificationsRouter, dataRouter);
export default V1;
