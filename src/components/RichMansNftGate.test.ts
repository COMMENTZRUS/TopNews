import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RichMansNftGate } from "./RichMansNftGate";

const ETH_WALLET = "0x1111111111111111111111111111111111111111";

let mockAuth = {
  ready: true,
  authenticated: true,
  user: {
    id: "did:privy:rich-test",
    email: { address: "test@example.com" },
    linkedAccounts: [{ type: "wallet", chainType: "ethereum", address: ETH_WALLET }],
  },
  login: vi.fn(),
  linkWallet: vi.fn(),
  getAccessToken: vi.fn(async () => "tok-1"),
};

let mockWallets: Array<{ address: string; chainType: string }> = [
  { address: ETH_WALLET, chainType: "ethereum" },
];

vi.mock("../assets/providers/authBridge", () => ({
  usePrivy: () => mockAuth,
  useWallets: () => ({ wallets: mockWallets }),
  useViewerSession: () => ({ username: "alice", usernameMissing: false, emailMissing: false }),
}));

vi.mock("../assets/providers/popupContext", () => ({
  usePopup: () => ({ isPopupOpen: false, setPopupOpen: vi.fn() }),
}));

vi.mock("../pages/usernamePopup", () => ({
  default: () => null,
}));

describe("RichMansNftGate (M-7 + L-6 exit, rpc_unavailable, retry & 401/403 revocation)", () => {
  const originalFetch = globalThis.fetch;
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    mockWallets = [{ address: ETH_WALLET, chainType: "ethereum" }];
    mockAuth = {
      ready: true,
      authenticated: true,
      user: {
        id: `did:privy:rich-test-${Math.random().toString(36).slice(2)}`,
        email: { address: "test@example.com" },
        linkedAccounts: [{ type: "wallet", chainType: "ethereum", address: ETH_WALLET }],
      },
      login: vi.fn(),
      linkWallet: vi.fn(),
      getAccessToken: vi.fn(async () => "tok-1"),
    };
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

  const renderGate = () =>
    React.createElement(
      MemoryRouter,
      { initialEntries: ["/a-rich-mans-news"] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, {
          path: "/",
          element: React.createElement("div", { "data-testid": "home-page" }, "TopNews Home"),
        }),
        React.createElement(Route, {
          path: "/a-rich-mans-news",
          element: React.createElement(
            RichMansNftGate,
            null,
            React.createElement("div", { "data-testid": "secret-feed" }, "Rich Feed Content"),
          ),
        }),
      ),
    );

  it("renders persistent Back to TopNews links, rpc_unavailable copy, Retry button, and exits on Escape", async () => {
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/users/rich-mans-config")) {
        return new Response(JSON.stringify({ openSeaUrl: "https://opensea.io/collection/original-sixty-nine" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          hasAccess: false,
          reason: "rpc_unavailable",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(renderGate());
      await Promise.resolve();
      await Promise.resolve();
    });

    // Click "Yes, I'm rich"
    const yesBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Yes, I'm rich"),
    );
    expect(yesBtn).toBeTruthy();
    await act(async () => {
      yesBtn!.click();
    });

    // Persistent exit links + rpc_unavailable copy + Retry button
    expect(container.textContent).toContain("← Back to TopNews");
    expect(container.textContent).toContain("Ethereum RPC nodes are temporarily unavailable");
    expect(container.textContent).not.toContain("No Original Sixty Nine NFT was found");
    expect(container.textContent).toContain("Re-check Wallet / Retry");

    // Pressing Escape navigates back to TopNews Home
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      await Promise.resolve();
    });
    expect(container.textContent).toContain("TopNews Home");
  });

  it("revokes granted UI access cleanly when re-verification returns 401 or 403", async () => {
    let accessCall = 0;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/users/rich-mans-config")) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      accessCall += 1;
      if (accessCall === 1) {
        return new Response(JSON.stringify({ hasAccess: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ message: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(renderGate());
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Rich Feed Content");

    // Trigger re-verification by linking another Ethereum wallet
    const ETH_WALLET_2 = "0x2222222222222222222222222222222222222222";
    mockAuth = {
      ...mockAuth,
      user: {
        ...mockAuth.user,
        linkedAccounts: [
          { type: "wallet", chainType: "ethereum", address: ETH_WALLET },
          { type: "wallet", chainType: "ethereum", address: ETH_WALLET_2 },
        ],
      },
    };
    mockWallets = [
      { address: ETH_WALLET, chainType: "ethereum" },
      { address: ETH_WALLET_2, chainType: "ethereum" },
    ];
    await act(async () => {
      root!.render(renderGate());
      await Promise.resolve();
      await Promise.resolve();
    });

    // Granted access MUST be revoked after 401
    expect(container.textContent).not.toContain("Rich Feed Content");
    expect(container.textContent).toContain("A RICH MAN'S NEWS");
  });

  it("H-12: immediately revokes granted access on account switch or wallet unlink and fails closed on transient 5xx", async () => {
    let callNum = 0;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/users/rich-mans-config")) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      callNum += 1;
      if (callNum === 1) {
        return new Response(JSON.stringify({ hasAccess: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      // Transient 503 for User B after switching accounts
      return new Response(JSON.stringify({ message: "Service Unavailable" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(renderGate());
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("Rich Feed Content");

    // Switch directly to a different user (non-OG69 User B) while backend returns transient 503
    const OTHER_ETH = "0x3333333333333333333333333333333333333333";
    mockAuth = {
      ...mockAuth,
      user: {
        id: `did:privy:other-user-${Math.random().toString(36).slice(2)}`,
        email: { address: "bob@example.com" },
        linkedAccounts: [{ type: "wallet", chainType: "ethereum", address: OTHER_ETH }],
      },
    };
    mockWallets = [{ address: OTHER_ETH, chainType: "ethereum" }];

    await act(async () => {
      root!.render(renderGate());
      await Promise.resolve();
      await Promise.resolve();
    });

    // Private children MUST NOT remain mounted for User B on transient 503!
    expect(container.textContent).not.toContain("Rich Feed Content");
    expect(container.textContent).toContain("A RICH MAN'S NEWS");
  });

  it("M-15: ignores unlinked browser extensions and Solana wallets in walletKey (no redundant RPC check)", async () => {
    let accessCalls = 0;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      const href = String(url);
      if (href.includes("/users/rich-mans-config")) {
        return new Response(JSON.stringify({}), { status: 200 });
      }
      accessCalls += 1;
      return new Response(JSON.stringify({ hasAccess: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root!.render(renderGate());
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(accessCalls).toBe(1);
    expect(container.textContent).toContain("Rich Feed Content");

    // Auto-connected unlinked Phantom (Solana) + unlinked MetaMask (ETH) appear in session wallets
    mockWallets = [
      { address: ETH_WALLET, chainType: "ethereum" },
      { address: "So11111111111111111111111111111111111111112", chainType: "solana" },
      { address: "0x9999999999999999999999999999999999999999", chainType: "ethereum" },
    ];
    await act(async () => {
      root!.render(renderGate());
      await Promise.resolve();
      await Promise.resolve();
    });

    // Must NOT trigger another `/users/me/rich-mans-access` RPC check
    expect(accessCalls).toBe(1);
  });
});
