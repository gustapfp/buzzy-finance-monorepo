import { ValidationError } from "./ValidationError";

// The same `validation_error` with its sentences in Portuguese; the routes that answer ValidationError stay in English.
export class InvalidFieldsError extends ValidationError {
  constructor(cause: unknown, fields: string[]) {
    super(cause, fields);
    this.message = `Estes campos não são válidos: ${fields.join(", ")}`;
    this.action = "Corrija os campos e tente de novo.";
  }
}
