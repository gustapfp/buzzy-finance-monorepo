import categoryModel from "../categories/model";
import notificationModel from "../notifications/model";
import pluggyConnectionModel from "../pluggyConnection/model";
import type { PersonalDataEraser } from "./types";

// They run in this order. A foreign key without cascade to a table here needs its own table emptied by an earlier entry.
export const PERSONAL_DATA_ERASERS: PersonalDataEraser[] = [
  {
    deleteAllOfUser: pluggyConnectionModel.deleteAllOfUser,
    tables: ["pluggy_connections", "pluggy_items", "pluggy_item_accounts"],
  },
  { deleteAllOfUser: notificationModel.deleteAllOfUser, tables: ["notifications"] },
  { deleteAllOfUser: categoryModel.deleteAllOfUser, tables: ["categories", "tags", "classification_rules"] },
];

export const ERASED_TABLES = PERSONAL_DATA_ERASERS.flatMap(({ tables }) => tables);

// The person's account and invitation, which "delete my data" keeps.
export const KEPT_TABLES = ["users", "session", "account", "verification"];
