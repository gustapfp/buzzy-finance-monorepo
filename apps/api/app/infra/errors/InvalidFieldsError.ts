import { ValidationError } from "./ValidationError";

export class InvalidFieldsError extends ValidationError {
  constructor(cause: unknown, fields: string[]) {
    super(cause, fields);
    this.message = `Estes campos não são válidos: ${fields.join(", ")}`;
    this.action = "Corrija os campos e tente de novo.";
  }
}
