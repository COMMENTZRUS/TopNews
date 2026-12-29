// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommentTrustBadge } from "../CommentTrustBadge";
import { getCommentProtocolApiBase, saveCustomIndexerOrigin } from "../../../lib/commentProtocol/constants";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("CommentTrustBadge (M-22 & L-12)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    const local = createMemoryStorage();
    Object.defineProperty(window, "localStorage", { value: local, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    saveCustomIndexerOrigin(null);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
    saveCustomIndexerOrigin(null);
  });

  it("suppresses ALL green checkmarks when localVerification.status is tampered and builds proofUrl from getCommentProtocolApiBase()", async () => {
    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(CommentTrustBadge, {
          compact: false,
          commentId: "a".repeat(64),
          cid: "bafytamperedcid1234",
          verifiedOnChain: true,
          commitTxSignature: "5".repeat(88),
          arweaveTxId: "A".repeat(43),
          humanityTier: 1,
          hasActiveStake: true,
          localVerification: {
            status: "tampered",
            sigValid: false,
            merkleValid: true,
            leafHashValid: true,
            targetHashValid: true,
            arweaveValid: true,
            contentAddressed: true,
            summary: "Signature verification failed",
          },
        }),
      );
    });

    // Must show tampered warning, zero green checkmarks (✓), and no "Merkle proof verified" / "Stored on IPFS" green rows
    expect(container.textContent).toContain("Unverified");
    expect(container.textContent).toContain("Signature verification failed");
    expect(container.textContent).not.toContain("✓");
    expect(container.textContent).not.toContain("Merkle proof verified");
    expect(container.textContent).not.toContain("Stored on IPFS");
    expect(container.innerHTML).not.toContain("#14b87a");
    expect(container.innerHTML).not.toContain("rgb(20, 184, 122)");

    // Proof link MUST use getCommentProtocolApiBase() (not hardcoded apex commentprotocol.com)
    const proofLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes("Proof"),
    );
    expect(proofLink).toBeTruthy();
    const expectedBase = getCommentProtocolApiBase().replace(/\/+$/, "");
    expect(proofLink?.getAttribute("href")).toBe(
      `${expectedBase}/api/v1/comment/${"a".repeat(64)}/proof`,
    );
  });

  it("renders Verified Locally with green checkmarks when verification succeeds", async () => {
    root = createRoot(container);
    await act(async () => {
      root!.render(
        React.createElement(CommentTrustBadge, {
          compact: false,
          commentId: "b".repeat(64),
          cid: "bafyverifiedcid1234",
          verifiedOnChain: true,
          commitTxSignature: "5".repeat(88),
          arweaveTxId: "B".repeat(43),
          humanityTier: 1,
          hasActiveStake: true,
          localVerification: {
            status: "verified",
            sigValid: true,
            merkleValid: true,
            leafHashValid: true,
            targetHashValid: true,
            arweaveValid: true,
            contentAddressed: true,
            summary: "Ed25519 + RFC-6962 verified",
          },
        }),
      );
    });

    expect(container.textContent).toContain("Verified Locally");
    expect(container.textContent).toContain("Merkle proof verified");
    expect(container.textContent).toContain("Stored on IPFS");
    expect(container.textContent).toContain("✓");
  });
});
