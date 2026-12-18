import express, { NextFunction, Request, Response } from "express";
import type { Express } from "express";
import { PORT } from "./config/consts";
import { logger } from "./utils/logger";
import V1Router from "./v1";
import cookieParser from "cookie-parser";
import { googleCallbackController } from "./v1/session/controller";
import { GOOGLE_CALLBACK_PATH } from "./v1/session/consts";

const app: Express = express();

app.use((req: Request, _res: Response, next: NextFunction) => {
  logger.info({ method: req.method, path: req.path }, "incoming request");
  next();
});
app.use(cookieParser());

app.use((req: Request, _res: Response, next: NextFunction) => {
  logger.info(`${req.method} ${req.url}`);
  next();
});

app.use(express.json());

app.use(`/api/v1`, V1Router);
app.get(GOOGLE_CALLBACK_PATH, googleCallbackController);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ message: "Not found" });
});

app.listen(PORT, () => {
  logger.info(`Server running on port ${PORT}`);
});

export default app;
