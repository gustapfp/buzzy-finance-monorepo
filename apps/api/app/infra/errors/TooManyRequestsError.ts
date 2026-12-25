import { BaseError } from "./BaseError";

export class TooManyRequestsError extends BaseError {
  constructor(cause?: unknown) {
    super({
      cause,
      name: "too_many_requests_error",
      message: "Too many requests.",
      action: "Wait a moment and try again.",
      status_code: 429,
    });
  }
}
