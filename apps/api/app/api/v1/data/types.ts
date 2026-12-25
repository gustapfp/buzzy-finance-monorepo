import type { ClientBase } from "pg";

export interface PersonalDataEraser {
  deleteAllOfUser: (userId: string, client: ClientBase) => Promise<void>;
  // The tables it empties, the ones below its root by ON DELETE CASCADE included.
  tables: string[];
}
