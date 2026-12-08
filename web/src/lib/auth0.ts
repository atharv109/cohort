// Auth0 server client. Imported only when auth is enabled (see proxy.ts and the staff layout).
// Env: AUTH0_DOMAIN, AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET, AUTH0_SECRET, APP_BASE_URL, AUTH0_AUDIENCE.
import { Auth0Client } from "@auth0/nextjs-auth0/server";

export const auth0 = new Auth0Client({
  authorizationParameters: {
    // The audience is what makes the access token valid for the Cohort API.
    audience: process.env.AUTH0_AUDIENCE ?? "https://cohort-api",
    scope: "openid profile email",
  },
});
