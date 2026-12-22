import { Router } from "express";
import statusRouter from "./status/route";
import migrationsRouter from "./migrations/route";
import usersRouter from "./users/route";
import sessionRouter from "./session/route";
import invitationsRouter from "./invitations/route";

const V1: Router = Router();

V1.use(statusRouter, migrationsRouter, usersRouter, sessionRouter, invitationsRouter);
export default V1;
