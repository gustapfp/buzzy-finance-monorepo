import { BaseError } from "./BaseError";

export class ForbiddenError extends BaseError {
  constructor(cause: unknown, message: string, action: string) {
    super({
      cause,
      name: "forbidden",
      message,
      action,
      status_code: 403,
    });
  }
}
