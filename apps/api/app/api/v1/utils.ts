import { NextFunction, Request, Response } from "express";
import { BaseError } from "infra/errors/BaseError";
import { InternalServerError } from "infra/errors/InternalServerError";
import { InvalidRequestError } from "infra/errors/InvalidRequestError";
import { MethodNotAllowed } from "infra/errors/MethodNotAllowed";
import { NotFoundError } from "infra/errors/NotFoundError";
import { asRecord } from "infra/utils";

// The 404 of a route that must look as if it did not exist.
export const routeNotFound = () => new NotFoundError(null, "Not found", "Check the address and try again.");

export const catchNotAllowedMethods = async (_request: Request, response: Response) => {
  const methodNotAllowedError = new MethodNotAllowed();
  return response.status(methodNotAllowedError.status_code).json(methodNotAllowedError);
};

export const handleUnexpectedError = async (error: unknown, response: Response) => {
  if (error instanceof BaseError) {
    return response.status(error.status_code).json(error);
  }
  const unexpectedError = new InternalServerError(error);
  return response.status(unexpectedError.status_code).json(unexpectedError);
};

// A request Express could not read, such as a body that is not JSON. Its own handler would print the error and send it
// back, and the parser's message quotes a piece of the body.
export const refuseUnreadableRequest = (error: unknown, _request: Request, response: Response, next: NextFunction) => {
  const { status } = asRecord(error);
  if (response.headersSent || typeof status !== "number" || status < 400 || status >= 500) {
    return next(error);
  }
  return response.status(status).json(new InvalidRequestError(status));
};
