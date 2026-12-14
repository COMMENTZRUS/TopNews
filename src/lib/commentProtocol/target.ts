import type { CommentTarget, CommentTargetType } from "./constants";

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
]);

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normalizeUrlTarget(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return raw.trim().toLowerCase();
  }
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase();
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
    url.port = "";
  }
  url.hash = "";
  const params = [...url.searchParams.entries()]
    .filter(([key]) => !TRACKING_PARAMS.has(key.toLowerCase()))
    .sort(([a], [b]) => a.localeCompare(b));
  url.search = "";
  for (const [key, value] of params) {
    url.searchParams.append(key, value);
  }
  let normalized = url.toString();
  if (normalized.endsWith("/") && url.pathname !== "/") {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

export function normalizeTargetId(type: CommentTargetType, id: string): string {
  const trimmed = id.trim();
  if (type === "url") return normalizeUrlTarget(trimmed);
  if (type === "domain") return trimmed.toLowerCase().replace(/^www\./, "");
  return trimmed;
}

export async function computeTargetHash(type: CommentTargetType, id: string): Promise<string> {
  const normalized = normalizeTargetId(type, id);
  return sha256Hex(`${type}:${normalized}`);
}

const CANONICAL_PUBLIC_ORIGIN = (
  import.meta.env.VITE_CANONICAL_PUBLIC_ORIGIN || "https://topnews.network"
)
  .trim()
  .replace(/\/+$/, "");

export function itemThreadTargetUrl(pathPrefix: string, itemId: string): CommentTarget {
  const id = normalizeUrlTarget(`${CANONICAL_PUBLIC_ORIGIN}${pathPrefix}/item/${itemId}`);
  return { type: "url", id };
}
