import React, { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HumanityCallbackPage from "./HumanityCallbackPage";
import * as humanity from "../lib/humanity";

let mockPrivyState = {
  ready: true,
  authenticated: true,
  user: { id: "did:privy:user-1" },
  login: vi.fn(),
  getAccessToken: vi.fn(async () => "access-token-1"),
};

vi.mock("../assets/providers/authBridge", () => ({
  usePrivy: () => mockPrivyState,
  useViewerSession: () => ({ username: "alice", usernameMissing: false, emailMissing: false }),
}));

vi.mock("../components/layout/HnPageShell", () => ({
  HnPageShell: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "shell" }, children),
  TopNewsBoardNavLinks: () => React.createElement("span", null, "nav"),
}));

describe("HumanityCallbackPage (H-19 StrictMode & auth hydration deadlock fix)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    mockPrivyState = {
      ready: true,
      authenticated: true,
      user: { id: "did:privy:user-1" },
      login: vi.fn(),
      getAccessToken: vi.fn(async () => "access-token-1"),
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
    vi.restoreAllMocks();
  });

  it("completes verification cleanly under StrictMode and when user.id/getAccessToken change mid-flight", async () => {
    let resolveCallback!: (v: humanity.HumanityCallbackResult) => void;
    const callbackPromise = new Promise<humanity.HumanityCallbackResult>((res) => {
      resolveCallback = res;
    });
    const completeSpy = vi
      .spyOn(humanity, "completeHumanityCallback")
      .mockReturnValue(callbackPromise);
    vi.spyOn(humanity, "fetchHumanityStatus").mockResolvedValue({
      verified: true,
      humanityVerified: true,
      humanityVerifiedAt: "2026-12-26T00:00:00.000Z",
      humanityConfigured: true,
      commentCount: 5,
      freeCommentLimit: 100,
      remainingFreeComments: 95,
      promptHumanityVerification: false,
    });

    const renderApp = () =>
      React.createElement(
        StrictMode,
        null,
        React.createElement(
          MemoryRouter,
          { initialEntries: ["/humanity/callback?code=CODE_123&state=STATE_456"] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: "/humanity/callback",
              element: React.createElement(HumanityCallbackPage),
            }),
            React.createElement(Route, {
              path: "/profile/badges",
              element: React.createElement("div", null, "Badges Page"),
            }),
          ),
        ),
      );

    root = createRoot(container);
    await act(async () => {
      root!.render(renderApp());
      await Promise.resolve();
    });

    // Must submit only once even under React StrictMode double-effect
    expect(completeSpy).toHaveBeenCalledTimes(1);
    expect(completeSpy).toHaveBeenCalledWith("access-token-1", "CODE_123", "STATE_456");

    // Simulate Privy re-hydrating user.id & getAccessToken identity mid-flight
    mockPrivyState = {
      ...mockPrivyState,
      user: { id: "did:privy:user-1-hydrated" },
      getAccessToken: vi.fn(async () => "access-token-2"),
    };
    await act(async () => {
      root!.render(renderApp());
      await Promise.resolve();
    });

    // Still only 1 OAuth code exchange
    expect(completeSpy).toHaveBeenCalledTimes(1);

    // Resolve OAuth exchange — must NOT be dropped/deadlocked on loading!
    await act(async () => {
      resolveCallback({
        ok: true,
        humanityVerified: true,
        palmVerified: true,
        isHuman: true,
        verifiedAt: "2026-12-26T00:00:00.000Z",
        expiresAt: null,
        returnTo: "/profile/badges",
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Hand scan verified!");
    expect(container.textContent).not.toContain("Verifying your Humanity Protocol palm scan credential");
  });
});
