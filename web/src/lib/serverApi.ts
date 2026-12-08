// Server-only staff fetch for server components (the `server-only` package is not installed, so this file
// must only ever be imported from server code). Returns null on any failure (401/403/404/network) so the
// client component falls back to its own loading and error states.
const BASE = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";
const AUTH_DISABLED = process.env.NEXT_PUBLIC_AUTH_DISABLED === "true";

async function authHeaders(): Promise<Record<string, string> | null> {
  if (AUTH_DISABLED) return {};
  try {
    const { auth0 } = await import("@/lib/auth0");
    const { token } = await auth0.getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : null;
  } catch {
    return null;
  }
}

export async function staffGet<T>(path: string, headers?: Record<string, string> | null): Promise<T | null> {
  try {
    const h = headers === undefined ? await authHeaders() : headers;
    if (h === null) return null;
    const res = await fetch(`${BASE}${path}`, { headers: h, cache: "no-store", signal: AbortSignal.timeout(4000) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Fetch the token once, then run the calls in parallel. */
export async function staffGetAll<T extends readonly string[]>(paths: T): Promise<{ [K in keyof T]: unknown | null }> {
  const headers = await authHeaders();
  return (await Promise.all(paths.map((p) => staffGet<unknown>(p, headers)))) as { [K in keyof T]: unknown | null };
}

/** Wall-clock time of the server render (kept here so server pages stay free of impure calls). */
export const serverNow = () => Date.now();
