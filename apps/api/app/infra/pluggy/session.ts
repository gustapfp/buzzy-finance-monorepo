// The key is a private field: serialising or inspecting a session shows nothing.
export class PluggySession {
  readonly #apiKey: string;

  constructor(apiKey: string) {
    this.#apiKey = apiKey;
  }

  static apiKeyOf(session: PluggySession): string {
    return session.#apiKey;
  }
}
