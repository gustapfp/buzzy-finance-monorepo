import sessionModel from "./model";
import { handleUnexpectedError } from "../utils";
import { GoogleRedirect, LoginRequest, LoginResponse } from "./types";
import { NextFunction, Request, Response } from "express";
import { GOOGLE_CALLBACK_PATH } from "./consts";

export const loginController = async (request: LoginRequest, response: LoginResponse) => {
  try {
    await sessionModel.login(request, response);
    return response.status(200).json({});
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const logoutController = async (request: Request, response: Response) => {
  try {
    await sessionModel.logout(request, response);
    return response.status(200).end();
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

const sendGoogleRedirect = (response: Response, redirect: GoogleRedirect) => {
  if (redirect.cookies.length > 0) {
    response.setHeader("Set-Cookie", redirect.cookies);
  }
  return response.redirect(302, redirect.location);
};

export const googleLoginController = async (request: Request, response: Response) => {
  try {
    return sendGoogleRedirect(response, await sessionModel.startGoogleLogin(request));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};

export const googleCallbackController = async (request: Request, response: Response, next: NextFunction) => {
  if (request.method !== "GET" || request.path !== GOOGLE_CALLBACK_PATH) {
    return next();
  }
  try {
    return sendGoogleRedirect(response, await sessionModel.finishGoogleLogin(request));
  } catch (err) {
    return handleUnexpectedError(err, response);
  }
};
