import { useEffect } from "react";
import {
  emitHumanityStatusUpdate,
  startHumanityHandScan,
  verifyGitcoinPassport,
  type GitcoinVerifyResult,
  type HumanityVerificationStatus,
} from "./humanity";

export const GITCOIN_PASSPORT_APP_URL = "https://app.passport.xyz";

const HUMANITY_CACHE_TTL_MS = 30_000;

let cachedHumanityStatus: {
  userId: string;
  fetchedAt: number;
  status: HumanityVerificationStatus;
} | null = null;

/**
 * Safely converts an unknown/API numeric string to a `bigint`, returning `fallback`
 * instead of throwing on malformed inputs.
 */
export function safeBigInt(
  value: string | number | bigint | null | undefined,
  fallback = 0n,
): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    return Number.isFinite(value) && Number.isInteger(value) ? BigInt(value) : fallback;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    try {
      return BigInt(trimmed);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function getCachedHumanityStatus(userId: string): HumanityVerificationStatus | null {
  if (
    userId &&
    cachedHumanityStatus &&
    cachedHumanityStatus.userId === userId &&
    Date.now() - cachedHumanityStatus.fetchedAt < HUMANITY_CACHE_TTL_MS
  ) {
    return cachedHumanityStatus.status;
  }
  return null;
}

export function setCachedHumanityStatus(
  userId: string,
  status: HumanityVerificationStatus,
): void {
  if (!userId) return;
  cachedHumanityStatus = { userId, fetchedAt: Date.now(), status };
}

/** Clears the 30s module-level Humanity status cache (e.g. right after OAuth callback). */
export function invalidateHumanityStatusCache(): void {
  cachedHumanityStatus = null;
}

export function extractPohErrorCode(err: unknown): string | null {
  if (typeof err === "object" && err !== null && "code" in err) {
    const raw = String((err as { code?: unknown }).code || "").trim();
    return raw || null;
  }
  return null;
}

export function shouldShowGitcoinPassportLink(code: string | null | undefined): boolean {
  return code === "GITCOIN_SCORE_TOO_LOW" || code === "GITCOIN_CREDENTIAL_EXPIRED";
}

/**
 * Resets transient redirect/loading state when a user navigates back via browser bfcache.
 */
export function useResetOnPageShow(reset: () => void): void {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPageShow = () => {
      reset();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [reset]);
}

export async function runHumanityHandScanStart(input: {
  getAccessToken: () => Promise<string | null>;
  returnTo?: string;
  authErrorMessage?: string;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const token = await input.getAccessToken();
    if (!token) {
      return {
        ok: false,
        message:
          input.authErrorMessage ??
          "Sign in again to start Humanity Protocol hand scan verification.",
      };
    }
    await startHumanityHandScan(token, input.returnTo);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : "Unable to start Humanity Protocol hand scan verification.",
    };
  }
}

export type GitcoinFlowResult =
  | {
      ok: true;
      result: GitcoinVerifyResult;
      notice: string;
    }
  | {
      ok: false;
      message: string;
      code: string | null;
      showPassportLink: boolean;
    };

export async function runGitcoinPassportVerify(input: {
  getAccessToken: () => Promise<string | null>;
  linkWallet: (chainType?: "ethereum-and-solana" | "ethereum-only" | "solana-only") => void;
  userId?: string;
  onStatusUpdate?: (status: HumanityVerificationStatus) => void;
  onRefreshFallback?: () => Promise<void>;
}): Promise<GitcoinFlowResult> {
  try {
    const token = await input.getAccessToken();
    if (!token) {
      return {
        ok: false,
        message: "Sign in again to verify your Gitcoin Passport.",
        code: null,
        showPassportLink: false,
      };
    }
    const res = await verifyGitcoinPassport(token);
    if (res.humanVerification) {
      if (input.userId) {
        setCachedHumanityStatus(input.userId, res.humanVerification);
      } else {
        invalidateHumanityStatusCache();
      }
      input.onStatusUpdate?.(res.humanVerification);
      emitHumanityStatusUpdate(res.humanVerification);
    } else if (input.onRefreshFallback) {
      await input.onRefreshFallback();
    }
    return {
      ok: true,
      result: res,
      notice: `✓ Gitcoin Passport verified (score ${res.score.toFixed(1)} / ${res.threshold})! Unlocked the 🪪 Gitcoin Passport badge & Prize Pool payout eligibility.`,
    };
  } catch (err: unknown) {
    const code = extractPohErrorCode(err);
    if (code === "GITCOIN_NO_ETH_WALLET") {
      input.linkWallet("ethereum-only");
    }
    return {
      ok: false,
      message:
        err instanceof Error
          ? err.message
          : "Unable to verify Gitcoin Passport right now.",
      code,
      showPassportLink: shouldShowGitcoinPassportLink(code),
    };
  }
}
