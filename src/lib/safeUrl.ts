function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Allow only http/https external URLs to prevent `javascript:`/`data:` XSS in `<a href>`. */
export function safeExternalHref(raw: string | undefined | null): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("//") || hasControlChars(trimmed)) return undefined;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    return parsed.hostname ? parsed.toString() : undefined;
  } catch {
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return undefined;
    try {
      const parsed = new URL(`https://${trimmed}`);
      if (parsed.protocol !== "https:" || !parsed.hostname) return undefined;
      return parsed.toString();
    } catch {
      return undefined;
    }
  }
}

/** Extract root domain safely without throwing on malformed URLs. */
export function stripToDomain(url: string | undefined | null): string {
  if (!url) return "";
  try {
    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const hostname = new URL(normalized).hostname;
    const domain = hostname.replace(/^www\./, "");
    const parts = domain.split(".");
    return parts.length >= 2 ? parts.slice(-2).join(".") : domain;
  } catch {
    return "";
  }
}

export function timeSince(dateInput: Date | string | undefined | null): string {
  if (!dateInput) return "";
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  let interval = seconds / 31536000;
  if (interval > 1) return `${Math.floor(interval)} years ago`;
  interval = seconds / 2592000;
  if (interval > 1) return `${Math.floor(interval)} months ago`;
  interval = seconds / 86400;
  if (interval > 1) return `${Math.floor(interval)} days ago`;
  interval = seconds / 3600;
  if (interval > 1) return `${Math.floor(interval)} hours ago`;
  interval = seconds / 60;
  if (interval > 1) return `${Math.floor(interval)} minutes ago`;
  return `${Math.floor(seconds)} seconds ago`;
}
