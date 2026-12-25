import type { Request, Response } from "express";
import sessionModel from "../session/model";
import { handleUnexpectedError } from "../utils";
import dataModel from "./model";

export const deleteMyDataController = async (request: Request, response: Response) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    await dataModel.deleteMyData(user.id);
    return response.status(204).end();
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
