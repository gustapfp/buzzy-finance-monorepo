import { DB } from "infra/database/database";
import { PERSONAL_DATA_ERASERS } from "./consts";

const deleteMyData = async (userId: string): Promise<void> =>
  await DB.transaction(async (client) => {
    for (const { deleteAllOfUser } of PERSONAL_DATA_ERASERS) {
      await deleteAllOfUser(userId, client);
    }
  });

export const dataModel = {
  deleteMyData,
};

export default dataModel;
