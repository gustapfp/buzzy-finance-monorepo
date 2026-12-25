import type { Request } from "express";
import sessionModel from "../session/model";
import { handleUnexpectedError } from "../utils";
import notificationModel from "./model";
import type { NotificationListResponse, NotificationReadRequest, NotificationResponse } from "./types";

export const listNotificationsController = async (request: Request, response: NotificationListResponse) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    return response.status(200).json(await notificationModel.listNotifications(user.id));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const readNotificationController = async (request: NotificationReadRequest, response: NotificationResponse) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    return response.status(200).json(await notificationModel.markRead(user.id, request.params.id, request.body));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
