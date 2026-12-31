import type { ClientBase } from "pg";
import { DB } from "infra/database/database";
import { InvalidFieldsError } from "infra/errors/InvalidFieldsError";
import { NotFoundError } from "infra/errors/NotFoundError";
import { asRecord, isUuid } from "infra/utils";
import {
  DELETE_NOTIFICATIONS_OF_USER_STATEMENT,
  INSERT_NOTIFICATION_STATEMENT,
  LIST_NOTIFICATIONS_STATEMENT,
  MARK_NOTIFICATION_READ_STATEMENT,
} from "./consts";
import type { NewNotification, Notification, NotificationReadRequestBody, NotificationResponseBody } from "./types";

const toResponseBody = (notification: Notification): NotificationResponseBody => ({
  id: notification.id,
  kind: notification.kind,
  subject: notification.subject,
  data: notification.data,
  read_at: notification.read_at?.toISOString() ?? null,
  created_at: notification.created_at.toISOString(),
});

// Writes nothing when the same notice was written in this São Paulo month.
const notify = async ({ userId, kind, subject, data }: NewNotification, client: ClientBase): Promise<void> => {
  await client.query(INSERT_NOTIFICATION_STATEMENT, [userId, kind, subject, data]);
};

const listNotifications = async (userId: string): Promise<NotificationResponseBody[]> => {
  const result = await DB.query(LIST_NOTIFICATIONS_STATEMENT, [userId]);
  return result.rows.map(toResponseBody);
};

const markRead = async (
  userId: string,
  id: string,
  body: NotificationReadRequestBody | undefined,
): Promise<NotificationResponseBody> => {
  if (asRecord(body).read !== true) {
    throw new InvalidFieldsError(null, ["read"]);
  }
  const result = isUuid(id) ? await DB.query(MARK_NOTIFICATION_READ_STATEMENT, [id, userId]) : undefined;
  const notification: Notification | undefined = result?.rows[0];
  if (!notification) {
    throw new NotFoundError(null, "Não encontramos essa notificação", "Atualize a lista de notificações");
  }
  return toResponseBody(notification);
};

const deleteAllOfUser = async (userId: string, client: ClientBase): Promise<void> => {
  await client.query(DELETE_NOTIFICATIONS_OF_USER_STATEMENT, [userId]);
};

export const notificationModel = {
  notify,
  listNotifications,
  markRead,
  deleteAllOfUser,
};

export default notificationModel;
