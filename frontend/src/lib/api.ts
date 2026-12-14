import { firebase } from "./firebase.ts";
import { appError } from "./timeout.ts";

/*
  The browser's connection to our Java backend. Every request carries the person's Firebase ID token; the backend
  checks it and works out the person's organization itself (the browser never says which organization to use).

  What can go wrong, and what we do (each becomes an error code that authErrors.ts turns into a sentence):
    - no VITE_API_URL            -> api/not-configured (the features that need the backend say so, nothing else breaks)
    - network down / CORS / DNS  -> api/unreachable
    - no answer in 10 seconds    -> api/timeout (the request is cancelled)
    - 401 (token rejected)       -> get a FRESH token once and try again; if still 401, api/unauthorized
    - 403 / 404 / 400            -> api/forbidden, api/no-organization, api/bad-request
    - 503 (backend can't reach its data) or any 5xx -> api/unavailable
    - an answer that is not the JSON we expect -> api/error (we never trust the shape; see parse* in each caller)
*/
const REQUEST_TIMEOUT_MS = 10_000;

export function apiBase(): string | null {
  const base = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, "");
  return base ? base : null;
}

async function send(url: string, init: RequestInit, token: string, signal: AbortSignal): Promise<Response> {
  return fetch(url, { ...init, signal, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
}

export async function callApi(path: string, init: RequestInit = {}, fetchImpl: typeof send = send): Promise<unknown> {
  const base = apiBase();
  if (!base) throw appError("api/not-configured");
  const user = firebase?.auth.currentUser;
  if (!user) throw appError("api/unauthorized");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetchImpl(base + path, init, await user.getIdToken(), controller.signal);
      if (response.status === 401) {
        // The token may simply have expired a moment ago: ask for a new one once.
        response = await fetchImpl(base + path, init, await user.getIdToken(true), controller.signal);
      }
    } catch (error: unknown) {
      if (controller.signal.aborted) throw appError("api/timeout");
      throw appError(error instanceof Error && "code" in error && typeof error.code === "string" && error.code.startsWith("auth/") ? "api/unauthorized" : "api/unreachable");
    }

    if (response.status === 401) throw appError("api/unauthorized");
    if (response.status === 403) throw appError("api/forbidden");
    if (response.status === 404) throw appError("api/no-organization");
    if (response.status === 400) throw appError("api/bad-request");
    if (!response.ok) throw appError("api/unavailable");
    try {
      return await response.json();
    } catch {
      throw appError("api/error");
    }
  } finally {
    clearTimeout(timer);
  }
}
