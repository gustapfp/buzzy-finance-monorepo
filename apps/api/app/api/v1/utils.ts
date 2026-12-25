import { STATUS_CODES } from "node:http";
import { NextFunction, Request, Response } from "express";
import { BaseError } from "infra/errors/BaseError";
import { InternalServerError } from "infra/errors/InternalServerError";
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

// Express's own handler prints the error of a request it could not read and, outside production, sends it back. The
// parser's message quotes a piece of the body, so that handler gets an error with the same status and nothing else.
export const hideUnreadableBody = (error: unknown, _request: Request, _response: Response, next: NextFunction) => {
  const { status } = asRecord(error);
  const isUnreadable = typeof status === "number" && status >= 400 && status < 500;
  next(isUnreadable ? Object.assign(new Error(STATUS_CODES[status]), { status }) : error);
};
