import { Router } from "express";
import statusRouter from "./status/route";
import migrationsRouter from "./migrations/route";
import usersRouter from "./users/route";
import sessionRouter from "./session/route";
import invitationsRouter from "./invitations/route";
import dataRouter from "./data/route";
import notificationsRouter from "./notifications/route";
import pluggyConnectionRouter from "./pluggyConnection/route";

const V1: Router = Router();

V1.use(
  statusRouter,
  migrationsRouter,
  usersRouter,
  sessionRouter,
  invitationsRouter,
  pluggyConnectionRouter,
  notificationsRouter,
  dataRouter,
);
export default V1;
