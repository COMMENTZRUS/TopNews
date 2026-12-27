import { afterEach, describe, expect, it, vi } from "vitest";
import * as humanity from "./humanity";
import { runGitcoinPassportVerify, shouldShowGitcoinPassportLink } from "./pohClient";

describe("pohClient Gitcoin Passport error CTA handling (L-4 / L-6)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows app.passport.xyz CTA for both GITCOIN_SCORE_TOO_LOW and GITCOIN_CREDENTIAL_EXPIRED", () => {
    expect(shouldShowGitcoinPassportLink("GITCOIN_SCORE_TOO_LOW")).toBe(true);
    expect(shouldShowGitcoinPassportLink("GITCOIN_CREDENTIAL_EXPIRED")).toBe(true);
    expect(shouldShowGitcoinPassportLink("GITCOIN_NO_ETH_WALLET")).toBe(false);
    expect(shouldShowGitcoinPassportLink(null)).toBe(false);
    expect(shouldShowGitcoinPassportLink(undefined)).toBe(false);
  });

  it("returns showPassportLink: true when verifyGitcoinPassport throws GITCOIN_CREDENTIAL_EXPIRED", async () => {
    const expiredErr = Object.assign(new Error("Passport stamps expired"), {
      code: "GITCOIN_CREDENTIAL_EXPIRED",
    });
    vi.spyOn(humanity, "verifyGitcoinPassport").mockRejectedValue(expiredErr);
    const linkWallet = vi.fn();

    const res = await runGitcoinPassportVerify({
      getAccessToken: async () => "test-token",
      linkWallet,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("GITCOIN_CREDENTIAL_EXPIRED");
      expect(res.showPassportLink).toBe(true);
    }
    expect(linkWallet).not.toHaveBeenCalled();
  });

  it("opens ethereum-only wallet linking on GITCOIN_NO_ETH_WALLET", async () => {
    const noEthErr = Object.assign(new Error("No Ethereum wallet"), {
      code: "GITCOIN_NO_ETH_WALLET",
    });
    vi.spyOn(humanity, "verifyGitcoinPassport").mockRejectedValue(noEthErr);
    const linkWallet = vi.fn();

    const res = await runGitcoinPassportVerify({
      getAccessToken: async () => "test-token",
      linkWallet,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.showPassportLink).toBe(false);
    }
    expect(linkWallet).toHaveBeenCalledWith("ethereum-only");
  });
});
