# M2

## M2I29 — Setup Google and Microsoft provider

Google sign-in in the API: designed in [google-login.md](M2I29/google-login.md), confirmed by the user 2026-12-05. That document wins if this list and it disagree. Microsoft sign-in and the web screens come in a later round; the earlier plan, [social-login.md](M2I29/social-login.md), is superseded.

### Google Cloud Console

1. Create an OAuth client of type Web application.
2. Add an authorized redirect URI for each environment: `http://localhost:8080/api/auth/callback/google` locally and `https://{DOMAIN}/api/auth/callback/google` in production. Do not copy the Better Auth sample (`localhost:3000`).
3. Put the client id and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: locally in a gitignored `apps/api/.env.development.local`, in production in the VPS `.env`. Never in a committed file.

### This API

Specified in [google-login.md](M2I29/google-login.md). Not repeated here.
