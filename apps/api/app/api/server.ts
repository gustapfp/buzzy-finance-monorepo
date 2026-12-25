import express, { NextFunction, Request, Response } from "express";
import type { Express } from "express";
import { PORT } from "./config/consts";
import { logger } from "./utils/logger";
import V1Router from "./v1";
import cookieParser from "cookie-parser";
import { googleCallbackController } from "./v1/session/controller";
import { GOOGLE_CALLBACK_PATH } from "./v1/session/consts";
import { refuseUnlessDirect } from "./v1/invitations/controller";
import { limitRequests } from "./requestLimit/controller";
import { hideUnreadableBody } from "./v1/utils";
import { encryptionKey } from "infra/custody/secretCustody";

// Without a key that works, no secret can be saved or read: the process ends here, before it listens.
encryptionKey();

const app: Express = express();

app.use((req: Request, _res: Response, next: NextFunction) => {
  logger.info({ method: req.method, path: req.path }, "incoming request");
  next();
});
app.use(limitRequests);
app.use(cookieParser());

app.use((req: Request, _res: Response, next: NextFunction) => {
  logger.info(`${req.method} ${req.url}`);
  next();
});

// Ahead of the body parser: a proxied request gets 404 even when its body is not valid JSON.
app.use("/api/v1/invitations", refuseUnlessDirect);

app.use(express.json());

app.use(`/api/v1`, V1Router);
app.get(GOOGLE_CALLBACK_PATH, googleCallbackController);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ message: "Not found" });
});

app.use(hideUnreadableBody);

app.listen(PORT, () => {
  logger.info(`Server running on port ${PORT}`);
});

export default app;
