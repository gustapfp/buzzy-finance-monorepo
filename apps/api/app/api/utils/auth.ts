import { DB, DB_POOL } from "infra/database/database";
import { mailManager } from "infra/email/mailManager";
import { PERMISSIONS } from "infra/auth/authorization";
import { SET_USER_PERMISSIONS_STATEMENT } from "api/v1/users/consts";
import userModel from "api/v1/users/model";
import { generateUsername } from "api/v1/users/helpers";
import type { IncomingHttpHeaders } from "http";
import type { Response } from "express";

type HookContext = { path?: string; params?: Record<string, string | undefined> } | null | undefined;

// D9 (docs/Roadmap/M2/M2I29/google-login.md): nothing reads a provider's tokens after sign-in, so none is stored. Every account write sets all three
// to NULL, including a repeat sign-in, whose write leaves out a refresh token Google did not send.
const NO_PROVIDER_TOKENS = { accessToken: null, refreshToken: null, idToken: null };

const isGoogleCallback = (ctx: HookContext) =>
  typeof ctx?.path === "string" && ctx.path.startsWith("/callback") && ctx.params?.id === "google";

const createAuth = async () => {
  const { betterAuth } = await import("better-auth");
  const { APIError } = await import("better-auth/api");
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BASE_URL;
  if (!secret || !baseURL) {
    throw new Error("BETTER_AUTH_SECRET and BASE_URL are required");
  }
  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!googleClientId || !googleClientSecret) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required");
  }

  const webappURL = process.env.WEBAPP_URL ?? baseURL;

  return betterAuth({
    secret,
    baseURL,
    database: DB_POOL,
    trustedOrigins: [webappURL],
    onAPIError: {
      errorURL: `${webappURL}/login`,
    },
    socialProviders: {
      google: {
        clientId: googleClientId,
        clientSecret: googleClientSecret,
      },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: false,
      requireEmailVerification: true,
    },
    emailVerification: {
      expiresIn: 900,
      sendVerificationEmail: async ({ user, token }) => {
        // A pending invitation has no password to activate: only a row with a `credential` account gets a link.
        // Read through the library's adapter: sign-up calls this inside its transaction, before the account commits.
        const { internalAdapter } = await (await getAuth()).$context;
        if (!(await internalAdapter.findCredentialAccount(user.id))) {
          return;
        }
        const activationLink = `${process.env.WEBAPP_URL}/register/activate?token=${encodeURIComponent(token)}`;
        await mailManager.sendEmail({
          from: process.env.EMAIL_SENDER || "",
          to: user.email,
          subject: "Ative a sua conta na Buzzy Finance",
          text:
            "Olá " +
            user.name +
            ",\n\nPor favor, ative a sua conta clicando no seguinte link:\n\n" +
            activationLink +
            "\n\n Nos vemos logo. Muito Obrigado!",
        });
      },
      afterEmailVerification: async (user) => {
        await DB.query(SET_USER_PERMISSIONS_STATEMENT, [user.name, [PERMISSIONS.CREATE_OWN_SESSION]]);
      },
    },
    user: {
      modelName: "users",
      fields: {
        name: "username",
        emailVerified: "email_verified",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
      additionalFields: {
        usernameConfirmedAt: {
          type: "date",
          required: false,
          input: false,
          fieldName: "username_confirmed_at",
        },
      },
    },
    session: {
      expiresIn: 2592000,
      updateAge: 0,
      modelName: "session",
      fields: {
        expiresAt: "expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
        ipAddress: "ip_address",
        userAgent: "user_agent",
        userId: "user_id",
      },
    },
    account: {
      accountLinking: {
        requireLocalEmailVerified: false,
      },
      modelName: "account",
      fields: {
        accountId: "account_id",
        providerId: "provider_id",
        userId: "user_id",
        accessToken: "access_token",
        refreshToken: "refresh_token",
        idToken: "id_token",
        accessTokenExpiresAt: "access_token_expires_at",
        refreshTokenExpiresAt: "refresh_token_expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    verification: {
      modelName: "verification",
      fields: {
        expiresAt: "expires_at",
        createdAt: "created_at",
        updatedAt: "updated_at",
      },
    },
    advanced: {
      database: {
        generateId: "uuid",
      },
      defaultCookieAttributes: {
        sameSite: "strict",
      },
      cookies: {
        state: {
          attributes: {
            sameSite: "lax",
          },
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            if (!isGoogleCallback(ctx)) {
              return;
            }
            if (user.emailVerified !== true) {
              throw new APIError("FORBIDDEN", { code: "email_not_verified", message: "Google email is not verified" });
            }
            return { data: { name: await generateUsername(user.email), usernameConfirmedAt: null } };
          },
          after: async (user, ctx) => {
            if (isGoogleCallback(ctx)) {
              await userModel.grantSignedInPermissions(user.id);
            }
          },
        },
      },
      account: {
        create: {
          before: async (account) => {
            if (account.providerId !== "google") {
              return { data: NO_PROVIDER_TOKENS };
            }
            const outcome = await userModel.prepareGoogleAttach(account.userId, account.accountId);
            if (outcome === "account_conflict") {
              throw new APIError("CONFLICT", {
                code: "account_conflict",
                message: "This account already has another Google identity",
              });
            }
            return { data: NO_PROVIDER_TOKENS };
          },
        },
        update: {
          before: async () => ({ data: NO_PROVIDER_TOKENS }),
        },
      },
    },
  });
};

let authPromise: ReturnType<typeof createAuth> | undefined;

export const getAuth = () => {
  authPromise ??= createAuth();
  return authPromise;
};

export const toAuthHeaders = async (headers: IncomingHttpHeaders) => {
  const { fromNodeHeaders } = await import("better-auth/node");
  return fromNodeHeaders(headers);
};

export const libraryStatusCode = (err: unknown): number | undefined => {
  if (typeof err !== "object" || err === null || !("statusCode" in err)) {
    return undefined;
  }
  const statusCode = (err as { statusCode: unknown }).statusCode;
  return typeof statusCode === "number" && Number.isFinite(statusCode) ? statusCode : undefined;
};

export const copySetCookie = (from: globalThis.Response, to: Response) => {
  const cookies = from.headers.getSetCookie();
  if (cookies.length > 0) {
    to.setHeader("Set-Cookie", cookies);
  }
};
