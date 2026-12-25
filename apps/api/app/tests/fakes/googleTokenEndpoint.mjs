// Test-only preload (`--import`), loaded by the `start:e2e`, `test` and `watch` scripts and never by `dev` or `start`.
// Plain JavaScript: Node also preloads it into worker threads (pino's log transport), which have no tsx loader.
// Better Auth's Google provider has Google's token address built in, so the API process answers it here.
// The authorization code is base64url JSON of the ID token claims a test wants; any other code is refused
// the way Google refuses a bad code. A code may carry `code_challenge`, the challenge of the trip it belongs
// to: like Google (RFC 7636 4.6), the exchange is then refused unless `code_verifier` hashes to it.
import { createHash } from "node:crypto";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

const parseClaims = (code) => {
  if (!code) {
    return null;
  }
  try {
    const claims = JSON.parse(Buffer.from(code, "base64url").toString("utf8"));
    return typeof claims === "object" && claims !== null ? claims : null;
  } catch {
    return null;
  }
};

const s256 = (verifier) => createHash("sha256").update(verifier).digest("base64url");

const requestUrl = (input) => {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
};

const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  if (!requestUrl(input).startsWith(GOOGLE_TOKEN_URL)) {
    return realFetch(input, init);
  }
  const body = new URLSearchParams(typeof init?.body === "string" ? init.body : String(init?.body ?? ""));
  const parsed = parseClaims(body.get("code"));
  if (!parsed) {
    return Response.json({ error: "invalid_grant", error_description: "Bad Request" }, { status: 400 });
  }
  const { code_challenge: challenge, ...claims } = parsed;
  const verifier = body.get("code_verifier");
  if (challenge !== undefined && (!verifier || s256(verifier) !== challenge)) {
    return Response.json({ error: "invalid_grant", error_description: "Invalid code verifier." }, { status: 400 });
  }
  const now = Math.floor(Date.now() / 1000);
  const idToken = [
    base64url({ alg: "RS256", typ: "JWT", kid: "fake" }),
    base64url({
      iss: "https://accounts.google.com",
      aud: process.env.GOOGLE_CLIENT_ID,
      iat: now,
      exp: now + 3600,
      ...claims,
    }),
    "fake-signature",
  ].join(".");
  return Response.json({
    access_token: "fake-access-token",
    id_token: idToken,
    token_type: "Bearer",
    expires_in: 3600,
    scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile",
  });
};
