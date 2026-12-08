// With login disabled (local dev, NEXT_PUBLIC_AUTH_DISABLED=true) Auth0's /auth/* routes do not exist,
// so "Sign in" goes straight to the dashboard and "Log out" is not shown.
export const loginOff = process.env.NEXT_PUBLIC_AUTH_DISABLED === "true";
export const signInHref = loginOff ? "/dashboard" : "/auth/login";
/** Spread onto <a href={signInHref}>: Auth0 routes are full-page redirects, the dashboard is not. */
export const signInAttrs = loginOff ? {} : { "data-no-transition": "" };
