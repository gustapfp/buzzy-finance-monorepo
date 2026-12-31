import type { Client } from "pg";
import { randomUUID } from "node:crypto";
import { createClient } from "infra/database/database";
import { waitForServices } from "infra/scripts/waitForServices";
import { accountsPage, newKey, newSecret } from "../pluggy/probeClient";
import { applyMigrations, callApi, cleanDatabase, setPluggyFake, signInNewPerson } from "../utils";
import type { PluggyFakeAnswer, PluggyFakeState, TestPerson } from "../utils";

export const BOTH_PERMISSIONS = ["create:session:own", "create:pluggy_connection:own"];
export const UNREACHABLE = {
  name: "pluggy_unreachable",
  message: "Não conseguimos falar com o Pluggy agora. Tente de novo em instantes",
  status_code: 503,
};
export const CREDENTIALS_REFUSED = {
  name: "pluggy_credentials_refused",
  message: "Confira o client id e o client secret",
  status_code: 422,
};

export const refusal = (status: number, codeDescription: string) => ({
  status,
  body: { code: status, codeDescription, message: "Refused" },
});
export const SECRET_REFUSED = refusal(401, "CLIENT_KEYS_UNAUTHORIZED");
export const SECRET_EXPIRED = refusal(401, "CLIENT_SECRET_EXPIRED");
export const DOWN = { status: 500, body: {} };

export const itemAnswer = (status: string, fields: Json = {}) => ({ status: 200, body: { status, ...fields } });

type NewBank = { item?: PluggyFakeAnswer; accounts?: object[] };

export type Credentials = { clientId: string; clientSecret: string; apiKey: string };

export const newCredentials = (): Credentials => ({
  clientId: randomUUID(),
  clientSecret: newSecret(),
  apiKey: newKey(),
});

export type Json = Record<string, unknown>;
export const jsonOf = async (response: Response) => ({
  status: response.status,
  body: (await response.json()) as Json,
});

// The database, three people whose sessions last for the whole file, and what the Pluggy fake answers them.
export class World {
  client!: Client;
  ana!: TestPerson;
  bob!: TestPerson;
  // Signed in without the permission to connect.
  carla!: TestPerson;
  private clients: PluggyFakeState["clients"] = {};

  async open() {
    await waitForServices();
    this.client = createClient();
    await this.client.connect();
    await cleanDatabase(this.client);
    await applyMigrations();
    this.ana = await signInNewPerson(this.client, "ana");
    this.bob = await signInNewPerson(this.client, "bob");
    this.carla = await signInNewPerson(this.client, "carla");
  }

  async reset() {
    await this.client.query("DELETE FROM pluggy_connections");
    await this.client.query("DELETE FROM notifications");
    await this.client.query("DELETE FROM classification_rules");
    await this.client.query("DELETE FROM categories");
    await this.client.query("DELETE FROM users WHERE id <> ALL($1)", [[this.ana.id, this.bob.id, this.carla.id]]);
    await this.setPermissions(this.ana, BOTH_PERMISSIONS);
    await this.setPermissions(this.carla, ["create:session:own"]);
    this.clients = {};
    this.publish();
  }

  async close() {
    await this.client.end();
  }

  async setPermissions(person: TestPerson, permissions: string[]) {
    await this.client.query("UPDATE users SET permission = $2 WHERE id = $1", [person.id, permissions]);
  }

  // Also empties the list of requests the fake received.
  publish() {
    setPluggyFake({ clients: this.clients });
  }

  pluggyAccepts(credentials: Credentials) {
    this.pluggyAnswersAuth(credentials, { status: 200, body: { apiKey: credentials.apiKey } });
  }

  pluggyAnswersAuth({ clientId, clientSecret }: Credentials, auth: PluggyFakeAnswer) {
    this.clients[clientId] = { items: {}, ...this.clients[clientId], secret: clientSecret, auth };
    this.publish();
  }

  pluggyHasItem(
    { clientId }: Credentials,
    itemId: string,
    answer: PluggyFakeAnswer,
    accounts: PluggyFakeAnswer = accountsPage([]),
  ) {
    const client = this.clients[clientId];
    if (!client) {
      throw new Error("Pluggy does not know this client yet");
    }
    client.items[itemId] = answer;
    client.accounts = { ...client.accounts, [itemId]: accounts };
    this.publish();
  }

  async connect(person: TestPerson): Promise<Credentials> {
    const credentials = newCredentials();
    this.pluggyAccepts(credentials);
    const response = await save(person, credentials);
    expect(response.status).toBe(200);
    this.publish();
    return credentials;
  }

  // The requests of the add itself are what `pluggyFakeRequests` then lists.
  async addBank(
    person: TestPerson,
    credentials: Credentials,
    { item = itemAnswer("UPDATED"), accounts = [] }: NewBank = {},
  ) {
    const itemId = randomUUID();
    this.pluggyHasItem(credentials, itemId, item, accountsPage(accounts));
    const { status, body } = await jsonOf(await add(person, itemId));
    expect(status).toBe(201);
    return { itemId, id: String(body.id), status };
  }

  async bankRows(person: TestPerson) {
    const { rows } = await this.client.query(
      `SELECT pluggy_items.*
      FROM pluggy_items
      JOIN pluggy_connections ON pluggy_connections.id = connection_id
      WHERE user_id = $1
      ORDER BY pluggy_items.created_at`,
      [person.id],
    );
    return rows;
  }

  async connectionRow(person: TestPerson) {
    const { rows } = await this.client.query("SELECT * FROM pluggy_connections WHERE user_id = $1", [person.id]);
    return rows[0];
  }

  async updateConnection(person: TestPerson, column: string, value: unknown) {
    await this.client.query(`UPDATE pluggy_connections SET ${column} = $2 WHERE user_id = $1`, [person.id, value]);
  }

  async count(table: string): Promise<number> {
    const { rows } = await this.client.query(`SELECT count(*)::int AS total FROM ${table}`);
    return rows[0].total;
  }
}

export const save = async (
  { cookie }: TestPerson,
  { clientId, clientSecret }: Omit<Credentials, "apiKey">,
  origin?: string,
) =>
  await callApi("PUT", "/pluggy-connection", {
    cookie,
    body: { client_id: clientId, client_secret: clientSecret },
    origin,
  });

export const add = async ({ cookie }: TestPerson, itemId: string, origin?: string) =>
  await callApi("POST", "/pluggy-connection/items", { cookie, body: { item_id: itemId }, origin });

export const remove = async ({ cookie }: TestPerson, id: string) =>
  await callApi("DELETE", `/pluggy-connection/items/${id}`, { cookie });

export const disconnect = async ({ cookie }: TestPerson) => await callApi("DELETE", "/pluggy-connection", { cookie });

export const deleteMyData = async ({ cookie }: TestPerson) => await callApi("DELETE", "/data", { cookie });

export const connectionOf = async ({ cookie }: TestPerson) =>
  await jsonOf(await callApi("GET", "/pluggy-connection", { cookie }));

const WINDOW = 8;

const randomPartOf = (secret: string) => secret.slice(secret.lastIndexOf("_") + 1);

// The JSON parser's error quotes only a piece of the body, so a search for the whole secret would miss it.
export const expectNoPieceOf = (secret: string, text: string) => {
  const random = randomPartOf(secret);
  expect(random.length).toBeGreaterThan(WINDOW);
  const pieces = Array.from({ length: random.length - WINDOW + 1 }, (_, start) => random.slice(start, start + WINDOW));
  expect(pieces.filter((piece) => text.includes(piece))).toEqual([]);
};

export const brokenAfterTheSecret = ({ clientId, clientSecret }: Credentials) =>
  `{"client_id":"${clientId}","client_secret":"${clientSecret}`;
export const onlyTheRandomPart = ({ clientSecret }: Credentials) => randomPartOf(clientSecret);
