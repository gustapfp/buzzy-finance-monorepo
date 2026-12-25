import type { NextFunction, Request, Response } from "express";
import { TooManyRequestsError } from "infra/errors/TooManyRequestsError";
import { isDirectRequest } from "../v1/invitations/helpers";
import { handleUnexpectedError } from "../v1/utils";
import { clientAddress, createRequestCounter } from "./helpers";

const requestCounter = createRequestCounter();

export const limitRequests = async (request: Request, response: Response, next: NextFunction) => {
  const peer = { remoteAddress: request.socket.remoteAddress, headers: request.headers };
  if (isDirectRequest(peer)) {
    return next();
  }
  const secondsToWait = requestCounter.secondsToWait(clientAddress(peer));
  if (secondsToWait === 0) {
    return next();
  }
  response.setHeader("Retry-After", secondsToWait);
  return handleUnexpectedError(new TooManyRequestsError(), response);
};
