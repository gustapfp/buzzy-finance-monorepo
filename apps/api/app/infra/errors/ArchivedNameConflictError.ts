import { BaseError } from "./BaseError";

export class ArchivedNameConflictError extends BaseError {
  constructor(cause: unknown, message: string, action: string) {
    super({
      cause,
      name: "archived_name_conflict",
      message,
      action,
      status_code: 409,
    });
  }
}
