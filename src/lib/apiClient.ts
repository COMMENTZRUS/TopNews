import { getApiBase } from "./apiBase";

export function buildAuthHeaders(
  token?: string | null,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function extractApiError(
  res: Response,
  fallback?: string,
): Promise<string> {
  try {
    const body = (await res.json()) as {
      message?: string | string[];
      error?: string;
    } | null;
    if (body) {
      if (Array.isArray(body.message) && body.message.length > 0) {
        return String(body.message[0]);
      }
      if (typeof body.message === "string" && body.message.trim()) {
        return body.message.trim();
      }
      if (typeof body.error === "string" && body.error.trim()) {
        return body.error.trim();
      }
    }
  } catch {
    /* ignore non-JSON body */
  }
  return fallback ?? `Request failed (${res.status})`;
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err;
  if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string" &&
    (err as { message: string }).message.trim()
  ) {
    return (err as { message: string }).message;
  }
  return fallback;
}

export function isAbortError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === "object" &&
      "name" in err &&
      (err as { name?: string }).name === "AbortError",
  );
}

export interface ApiFetchOptions extends Omit<RequestInit, "headers" | "body"> {
  token?: string | null;
  headers?: Record<string, string>;
  json?: unknown;
  body?: BodyInit | null;
}

/**
 * Wrapper around `fetch` against `getApiBase()` that handles JSON serialization and Bearer auth.
 */
export async function apiFetch(
  path: string,
  options: ApiFetchOptions = {},
): Promise<Response> {
  const { token, headers: extraHeaders, json, body, ...rest } = options;
  const headers = buildAuthHeaders(token, extraHeaders);
  let finalBody: BodyInit | null | undefined = body;
  if (json !== undefined) {
    if (!headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    finalBody = JSON.stringify(json);
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return fetch(`${getApiBase()}${normalizedPath}`, {
    ...rest,
    headers,
    body: finalBody,
  });
}

/**
 * Fetches records from a `POST .../findbyIds` endpoint in chunks of `<= chunkSize` (default 100)
 * so requests never violate the backend `@ArrayMaxSize(100)` DTO constraint.
 */
export async function fetchByIdsChunked<T>(input: {
  path: string;
  bodyKey: string;
  ids: string[];
  token?: string | null;
  signal?: AbortSignal;
  chunkSize?: number;
}): Promise<T[]> {
  const { path, bodyKey, ids, token, signal, chunkSize = 100 } = input;
  const cleanIds = Array.from(
    new Set(ids.map((id) => String(id ?? "").trim()).filter(Boolean)),
  );
  if (cleanIds.length === 0) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < cleanIds.length; i += chunkSize) {
    chunks.push(cleanIds.slice(i, i + chunkSize));
  }

  const results: T[] = [];
  for (const chunk of chunks) {
    const res = await apiFetch(path, {
      method: "POST",
      token,
      json: { [bodyKey]: chunk },
      signal,
    });
    if (!res.ok) {
      throw new Error(await extractApiError(res, `Failed to load items (${res.status})`));
    }
    const rows = (await res.json()) as T[];
    if (Array.isArray(rows)) {
      results.push(...rows);
    }
  }
  return results;
}
