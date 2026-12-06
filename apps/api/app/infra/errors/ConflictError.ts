import { BaseError } from "./BaseError";

export class ConflictError extends BaseError {
  constructor(cause: unknown, message: string, action: string) {
    super({
      cause,
      name: "conflict_error",
      message,
      action,
      status_code: 409,
    });
  }
}
