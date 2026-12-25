import { BaseError } from "./BaseError";

// `ValidationError` in Portuguese, for the routes whose messages a person reads.
export class InvalidFieldsError extends BaseError {
  constructor(fields: string[]) {
    super({
      cause: null,
      name: "validation_error",
      message: `Confira estes campos: ${fields.join(", ")}`,
      action: "Corrija os campos e tente de novo",
      status_code: 422,
    });
  }
}
