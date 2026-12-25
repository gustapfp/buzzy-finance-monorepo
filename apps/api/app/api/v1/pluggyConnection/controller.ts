import type { Request, Response } from "express";
import { PERMISSIONS } from "infra/auth/authorization";
import sessionModel from "../session/model";
import userModel from "../users/model";
import { handleUnexpectedError } from "../utils";
import pluggyConnectionModel from "./model";
import type { BankAddRequest, BankAddResponse, PluggyConnectionResponse, PluggyConnectionSaveRequest } from "./types";

export const getPluggyConnectionController = async (request: Request, response: PluggyConnectionResponse) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    return response.status(200).json(await pluggyConnectionModel.getConnection(user.id));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const savePluggyConnectionController = async (
  request: PluggyConnectionSaveRequest,
  response: PluggyConnectionResponse,
) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    await userModel.requirePermission(user.id, PERMISSIONS.CREATE_OWN_PLUGGY_CONNECTION);
    await pluggyConnectionModel.saveCredentials(user.id, request.body);
    return response.status(200).json(await pluggyConnectionModel.getConnection(user.id));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const addBankController = async (request: BankAddRequest, response: BankAddResponse) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    await userModel.requirePermission(user.id, PERMISSIONS.CREATE_OWN_PLUGGY_CONNECTION);
    const { bank, isNew } = await pluggyConnectionModel.addBank(user.id, request.body);
    return response.status(isNew ? 201 : 200).json(bank);
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const disconnectController = async (request: Request, response: Response) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    await pluggyConnectionModel.disconnect(user.id);
    return response.status(204).end();
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const removeBankController = async (request: Request<{ id: string }>, response: Response) => {
  try {
    const { user } = await sessionModel.validateUserSession(request);
    await pluggyConnectionModel.removeBank(user.id, request.params.id);
    return response.status(204).end();
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
