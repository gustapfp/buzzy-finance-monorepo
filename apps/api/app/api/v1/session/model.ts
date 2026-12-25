import { Request, Response } from "express";
import { UnauthorizedError } from "infra/errors/UnauthorizedError";
import { NotFoundError } from "infra/errors/NotFoundError";
import { copySetCookie, getAuth, libraryStatusCode, toAuthHeaders } from "api/utils/auth";
import { logger } from "api/utils/logger";
import { InternalServerError } from "infra/errors/InternalServerError";
import userModel from "../users/model";
import { DB } from "infra/database/database";
import { GOOGLE_STATE_IS_FRESH_STATEMENT, GOOGLE_STATE_MAX_AGE_SECONDS } from "./consts";
import { GoogleRedirect, GoogleRefusalCode, LoginRequestBody } from "./types";

const login = async (
  request: Request<Record<string, never>, unknown, LoginRequestBody | undefined>,
  response: Response,
) => {
  try {
    const { email, password } = request.body ?? { email: "", password: "" };
    const auth = await getAuth();
    const headers = await toAuthHeaders(request.headers);
    const webResponse = await auth.api.signInEmail({
      body: {
        email,
        password,
      },
      headers,
      asResponse: true,
    });
    if (!webResponse.ok) {
      const statusCode = webResponse.status;
      if (statusCode === 400 || statusCode === 401 || statusCode === 403) {
        throw new UnauthorizedError(null);
      }
      const detail = await webResponse.text();
      logger.error({ statusCode, detail }, "Error logging in");
      throw new InternalServerError(null);
    }
    copySetCookie(webResponse, response);
  } catch (err) {
    if (err instanceof InternalServerError) {
      throw err;
    }
    logger.error({ err, statusCode: libraryStatusCode(err) }, "Error logging in");
    if (err instanceof UnauthorizedError) {
      throw err;
    }
    const statusCode = libraryStatusCode(err);
    if (statusCode === 400 || statusCode === 401 || statusCode === 403) {
      throw new UnauthorizedError(err);
    }
    throw new InternalServerError(err);
  }
};

const logout = async (request: Request, response: Response) => {
  try {
    const auth = await getAuth();
    const headers = await toAuthHeaders(request.headers);
    const session = await auth.api.getSession({ headers });
    if (!session) {
      throw new UnauthorizedError(null);
    }
    const webResponse = await auth.api.signOut({
      headers,
      asResponse: true,
    });
    copySetCookie(webResponse, response);
  } catch (err) {
    logger.error(err, "Error logging out");
    throw err;
  }
};

const validateUserSession = async (request: Request) => {
  try {
    const auth = await getAuth();
    const headers = await toAuthHeaders(request.headers);
    const session = await auth.api.getSession({ headers });
    if (!session) {
      throw new UnauthorizedError(null);
    }
    return session;
  } catch (err) {
    logger.error(err, "Error validating user session");
    throw err;
  }
};

const getCurrentUser = async (request: Request, response: Response) => {
  try {
    const auth = await getAuth();
    const headers = await toAuthHeaders(request.headers);
    const webResponse = await auth.api.getSession({
      headers,
      asResponse: true,
    });
    const data = (await webResponse.json()) as {
      session?: { updatedAt: string; expiresAt: string };
      user?: { id: string };
    } | null;
    if (!data?.session || !data.user) {
      throw new UnauthorizedError(null);
    }
    let user;
    try {
      user = await userModel.findOneById(data.user.id);
    } catch (err) {
      if (err instanceof NotFoundError) {
        throw new UnauthorizedError(err);
      }
      throw err;
    }
    copySetCookie(webResponse, response);
    return {
      session: {
        updated_at: new Date(data.session.updatedAt).toISOString(),
        expires_at: new Date(data.session.expiresAt).toISOString(),
      },
      user: {
        username: user.username,
        email: user.email,
        permission: user.permission,
        username_confirmed_at: user.username_confirmed_at?.toISOString() ?? null,
        updated_at: user.updated_at.toISOString(),
      },
    };
  } catch (err) {
    logger.error(err, "Error getting session user");
    throw err;
  }
};

const GOOGLE_REFUSALS: Record<string, GoogleRefusalCode> = {
  access_denied: "access_denied",
  email_not_found: "email_not_verified",
  email_not_verified: "email_not_verified",
  account_not_linked: "email_not_verified",
  account_conflict: "account_conflict",
  not_invited: "not_invited",
};

const webappURL = () => process.env.WEBAPP_URL ?? process.env.BASE_URL ?? "";

const refuseGoogleLogin = (libraryCode: string | null): GoogleRedirect => {
  const code = (libraryCode && GOOGLE_REFUSALS[libraryCode]) || "try_again";
  logger.warn({ libraryCode, code }, "Google sign-in refused");
  return { location: `${webappURL()}/login?error=${code}`, cookies: [] };
};

const startGoogleLogin = async (request: Request): Promise<GoogleRedirect> => {
  try {
    const auth = await getAuth();
    const headers = await toAuthHeaders(request.headers);
    const webResponse = await auth.api.signInSocial({
      body: {
        provider: "google",
        callbackURL: webappURL(),
        errorCallbackURL: `${webappURL()}/login`,
      },
      headers,
      asResponse: true,
    });
    const body = (await webResponse.json()) as { url?: unknown } | null;
    if (!webResponse.ok || typeof body?.url !== "string") {
      logger.error({ statusCode: webResponse.status }, "Error starting Google sign-in");
      return refuseGoogleLogin(null);
    }
    return { location: body.url, cookies: webResponse.headers.getSetCookie() };
  } catch (err) {
    logger.error({ err, statusCode: libraryStatusCode(err) }, "Error starting Google sign-in");
    return refuseGoogleLogin(null);
  }
};

const googleStateIsStale = async (state: unknown): Promise<boolean> => {
  if (typeof state !== "string" || state.length === 0) {
    return false;
  }
  const result = await DB.query(GOOGLE_STATE_IS_FRESH_STATEMENT, [state, GOOGLE_STATE_MAX_AGE_SECONDS]);
  return result.rows[0]?.fresh === false;
};

const finishGoogleLogin = async (request: Request): Promise<GoogleRedirect> => {
  try {
    if (await googleStateIsStale(request.query.state)) {
      return refuseGoogleLogin("state_expired");
    }
    const auth = await getAuth();
    const url = new URL(request.originalUrl, process.env.BASE_URL);
    const webRequest = new globalThis.Request(url, {
      method: "GET",
      headers: await toAuthHeaders(request.headers),
    });
    const webResponse = await auth.handler(webRequest);
    const location = webResponse.headers.get("location");
    if (webResponse.status < 300 || webResponse.status >= 400 || !location) {
      logger.error({ statusCode: webResponse.status }, "Google callback did not redirect");
      return refuseGoogleLogin(null);
    }
    const target = new URL(location, process.env.BASE_URL);
    const libraryCode = target.searchParams.get("error");
    if (libraryCode !== null || target.pathname.startsWith("/api/auth/")) {
      return refuseGoogleLogin(libraryCode);
    }
    return { location, cookies: webResponse.headers.getSetCookie() };
  } catch (err) {
    logger.error({ err, statusCode: libraryStatusCode(err) }, "Error finishing Google sign-in");
    return refuseGoogleLogin(null);
  }
};

export const sessionModel = {
  startGoogleLogin,
  finishGoogleLogin,
  validateUserSession,
  getCurrentUser,
  login,
  logout,
};

export default sessionModel;
