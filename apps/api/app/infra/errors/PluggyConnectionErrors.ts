import { BaseError } from "./BaseError";

// None of these takes a cause: a cause could carry the request body or the gateway's result.
export class PluggyCredentialsRefusedError extends BaseError {
  constructor() {
    super({
      cause: null,
      name: "pluggy_credentials_refused",
      message: "Confira o client id e o client secret",
      action: "Copie os dois de novo no MeuPluggy e salve outra vez",
      status_code: 422,
    });
  }
}

export class PluggyUnreachableError extends BaseError {
  constructor() {
    super({
      cause: null,
      name: "pluggy_unreachable",
      message: "Não conseguimos falar com o Pluggy agora. Tente de novo em instantes",
      action: "Espere um pouco e tente de novo",
      status_code: 503,
    });
  }
}

export class PluggyConnectionChangedError extends BaseError {
  constructor() {
    super({
      cause: null,
      name: "pluggy_connection_changed",
      message: "Sua conexão mudou enquanto salvávamos. Tente de novo",
      action: "Confira sua conexão e tente de novo",
      status_code: 409,
    });
  }
}
