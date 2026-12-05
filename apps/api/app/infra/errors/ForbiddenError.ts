import { BaseError } from "./BaseError";

export class ForbiddenError extends BaseError {
  constructor(cause: unknown) {
    super({
      cause,
      name: "forbidden",
      message: "You can only change your own account.",
      action: "Use the username of the account you are logged in with.",
      status_code: 403,
    });
  }
}
