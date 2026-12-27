import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ReputationSnapshotBanner,
  buildPassportProofHref,
  safeSolscanTxHref,
  truncateRoot,
} from "./ReputationSnapshotBanner";

const TEST_SOL_WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const VALID_SOL_SIG = "5".repeat(88);
const VALID_ARWEAVE_TX = "A".repeat(43);

vi.mock("../../assets/providers/authBridge", () => ({
  usePrivy: () => ({
    user: {
      id: "did:privy:test",
      linkedAccounts: [
        { type: "wallet", chainType: "solana", address: TEST_SOL_WALLET },
      ],
    },
  }),
  useWallets: () => ({ wallets: [] }),
}));

describe("ReputationSnapshotBanner (M-8 on-chain snapshot & proof UI)", () => {
  const originalFetch = globalThis.fetch;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("validates Solscan tx URLs, Passport URLs, and truncates Merkle roots safely", () => {
    expect(safeSolscanTxHref(VALID_SOL_SIG)).toBe(`https://solscan.io/tx/${VALID_SOL_SIG}`);
    expect(safeSolscanTxHref("javascript:alert(1)")).toBeNull();
    expect(safeSolscanTxHref("short")).toBeNull();

    expect(buildPassportProofHref(TEST_SOL_WALLET)).toBe(
      `https://commentprotocol.com/passport/${TEST_SOL_WALLET}`,
    );
    expect(buildPassportProofHref("../evil")).toBeNull();
    expect(buildPassportProofHref("0x1234")).toBeNull();

    expect(truncateRoot("0x1234567890abcdef1234567890abcdef", 10, 8)).toBe(
      "0x12345678…90abcdef",
    );
  });

  it("fetches latest reputation snapshot + wallet proof and renders safe Solscan, Arweave, and Passport links", async () => {
    const rootHex = "0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/api/v1/reputation/snapshots/latest")) {
        return new Response(
          JSON.stringify({
            snapshot: {
              epochDate: "2026-12-26",
              reputationRoot: rootHex,
              leafCount: 142,
              solanaTxSig: VALID_SOL_SIG,
              arweaveTxId: VALID_ARWEAVE_TX,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (href.includes(`/api/v1/reputation/${TEST_SOL_WALLET}/proof`)) {
        return new Response(
          JSON.stringify({
            snapshot: {
              epochDate: "2026-12-26",
              reputationRoot: rootHex,
              leafCount: 142,
              solanaTxSig: VALID_SOL_SIG,
              arweaveTxId: VALID_ARWEAVE_TX,
            },
            entry: {
              walletAddress: TEST_SOL_WALLET,
              leafIndex: 7,
              merkleProof: ["0x11", "0x22", "0x33"],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(React.createElement(ReputationSnapshotBanner));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Epoch 2026-12-26");
    expect(container.textContent).toContain("142 wallets");
    expect(container.textContent).toContain("leaf #7, 3-step proof");

    const links = Array.from(container.querySelectorAll("a")).map((a) => ({
      text: a.textContent,
      href: a.getAttribute("href"),
    }));
    expect(links).toEqual(
      expect.arrayContaining([
        { text: "Solscan Tx ↗", href: `https://solscan.io/tx/${VALID_SOL_SIG}` },
        { text: "Arweave DA ↗", href: `https://arweave.net/${VALID_ARWEAVE_TX}` },
        {
          text: "Passport Proof ↗",
          href: `https://commentprotocol.com/passport/${TEST_SOL_WALLET}`,
        },
      ]),
    );
  });
});
