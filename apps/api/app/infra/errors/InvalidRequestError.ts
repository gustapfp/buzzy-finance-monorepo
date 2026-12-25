import { BaseError } from "./BaseError";

// Takes no cause on purpose: the parser's error quotes a piece of the body.
export class InvalidRequestError extends BaseError {
  constructor(status_code: number) {
    super({
      cause: null,
      name: "invalid_request_error",
      message: "The request could not be read.",
      action: "Check the body and the address of the request and try again.",
      status_code,
    });
  }
}
