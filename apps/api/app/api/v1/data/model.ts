import { inTransaction } from "infra/database/transaction";
import { PERSONAL_DATA_ERASERS } from "./consts";

const deleteMyData = async (userId: string): Promise<void> =>
  await inTransaction(async (client) => {
    for (const { deleteAllOfUser } of PERSONAL_DATA_ERASERS) {
      await deleteAllOfUser(userId, client);
    }
  });

export const dataModel = {
  deleteMyData,
};

export default dataModel;
