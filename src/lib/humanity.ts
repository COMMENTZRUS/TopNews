import { apiFetch, extractApiError } from "./apiClient";

export const HUMANITY_STATUS_UPDATED_EVENT = "topnews:humanity-status";

export interface HumanityVerificationStatus {
  verified: boolean;
  humanityVerified: boolean;
  humanityVerifiedAt: string | null;
  humanityConfigured: boolean;
  gitcoinVerified?: boolean;
  gitcoinVerifiedAt?: string | null;
  gitcoinScore?: number | null;
  gitcoinConfigured?: boolean;
  commentCount: number;
  freeCommentLimit: number;
  remainingFreeComments: number;
  eligibleForPrizePools?: boolean;
  promptHumanityVerification?: boolean;
}

export interface GitcoinVerifyResult {
  ok: boolean;
  gitcoinVerified: boolean;
  score: number;
  threshold: number;
  address: string;
  verifiedAt: string;
  expiresAt: string | null;
  humanVerification?: HumanityVerificationStatus;
}

export function emitHumanityStatusUpdate(
  status: HumanityVerificationStatus | null | undefined,
): void {
  if (!status || typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<HumanityVerificationStatus>(HUMANITY_STATUS_UPDATED_EVENT, {
      detail: status,
    }),
  );
}

export interface HumanityCallbackResult {
  ok: boolean;
  humanityVerified: boolean;
  palmVerified: boolean;
  isHuman: boolean;
  verifiedAt: string;
  expiresAt: string | null;
  returnTo: string;
}

export async function fetchHumanityStatus(
  token: string,
  signal?: AbortSignal,
): Promise<HumanityVerificationStatus | null> {
  const res = await apiFetch("/users/me/humanity/status", {
    method: "GET",
    token,
    cache: "no-store",
    signal,
  });
  if (!res.ok) return null;
  return (await res.json()) as HumanityVerificationStatus;
}

export function isSafeRelativeReturnTo(path: string | null | undefined): path is string {
  return typeof path === "string" && /^\/(?![/\\])/.test(path);
}

export async function startHumanityHandScan(
  token: string,
  returnTo?: string,
): Promise<void> {
  const safeReturnTo = isSafeRelativeReturnTo(returnTo)
    ? returnTo
    : typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : "/profile/badges";

  const res = await apiFetch("/users/me/humanity/start", {
    method: "POST",
    token,
    json: { returnTo: safeReturnTo },
  });

  if (!res.ok) {
    const msg = await extractApiError(
      res,
      "Unable to start Humanity Protocol hand scan verification.",
    );
    throw new Error(msg);
  }

  const data = (await res.json()) as { authorizeUrl?: string };
  const authorizeUrl = (data?.authorizeUrl || "").trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(authorizeUrl);
  } catch {
    throw new Error("Invalid Humanity Protocol authorization URL returned by server.");
  }
  const host = parsedUrl.hostname.toLowerCase();
  if (
    parsedUrl.protocol !== "https:" ||
    (host !== "humanity.org" && !host.endsWith(".humanity.org"))
  ) {
    throw new Error("Invalid Humanity Protocol authorization URL returned by server.");
  }

  window.location.assign(parsedUrl.toString());
}

export async function completeHumanityCallback(
  token: string,
  code: string,
  state: string,
): Promise<HumanityCallbackResult> {
  const res = await apiFetch("/users/me/humanity/callback", {
    method: "POST",
    token,
    json: { code, state },
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as {
      code?: string;
      message?: string;
    } | null;
    const err = new Error(
      payload?.message ||
        `Humanity Protocol verification failed (${res.status}).`,
    ) as Error & { code?: string };
    if (payload?.code) err.code = payload.code;
    throw err;
  }

  return (await res.json()) as HumanityCallbackResult;
}

export async function verifyGitcoinPassport(
  token: string,
): Promise<GitcoinVerifyResult> {
  const res = await apiFetch("/users/me/gitcoin/verify", {
    method: "POST",
    token,
  });

  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as {
      code?: string;
      message?: string;
      score?: number;
      threshold?: number;
      address?: string;
    } | null;
    const err = new Error(
      payload?.message ||
        `Gitcoin Passport verification failed (${res.status}).`,
    ) as Error & {
      code?: string;
      score?: number;
      threshold?: number;
      address?: string;
    };
    if (payload?.code) err.code = payload.code;
    if (typeof payload?.score === "number") err.score = payload.score;
    if (typeof payload?.threshold === "number") err.threshold = payload.threshold;
    if (payload?.address) err.address = payload.address;
    throw err;
  }

  return (await res.json()) as GitcoinVerifyResult;
}
