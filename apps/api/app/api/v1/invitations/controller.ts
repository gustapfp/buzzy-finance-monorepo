import type { NextFunction } from "express";
import invitationModel from "./model";
import { handleUnexpectedError, routeNotFound } from "../utils";
import { isDirectRequest } from "./helpers";
import type { InvitationCreateRequest, InvitationCreateResponse } from "./types";

export const refuseUnlessDirect = async (
  request: InvitationCreateRequest,
  response: InvitationCreateResponse,
  next: NextFunction,
) => {
  if (isDirectRequest({ remoteAddress: request.socket.remoteAddress, headers: request.headers })) {
    return next();
  }
  return handleUnexpectedError(routeNotFound(), response);
};

export const createInvitationController = async (
  request: InvitationCreateRequest,
  response: InvitationCreateResponse,
) => {
  try {
    const invitation = await invitationModel.inviteUser(request.body);
    return response.status(201).json(invitation);
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
