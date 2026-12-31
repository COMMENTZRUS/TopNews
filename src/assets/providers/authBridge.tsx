import React, {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { apiFetch } from "../../lib/apiClient";
import { getResolvedPrivyAppId } from "../../lib/privyAppId";
import { clearRichMansGrantCache } from "../../lib/richMansGrantCache";

function clearProtocolSessionCaches(): void {
  void import("@commentzrus/protocol-sdk/browser")
    .then(({ clearWebDelegatedSession, clearWatchdogPosts }) => {
      clearWebDelegatedSession();
      clearWatchdogPosts();
    })
    .catch(() => {
      /* ignore dynamic cleanup errors */
    });
  void import("../../lib/commentProtocol/adapter")
    .then(({ clearHeadlineProtocolCache }) => {
      clearHeadlineProtocolCache();
    })
    .catch(() => {
      /* ignore dynamic cleanup errors */
    });
}

const PrivyAuthMount = lazy(() => import("./privyMount"));

export type LinkWalletChainFilter = "ethereum-and-solana" | "ethereum-only" | "solana-only";

export interface LinkedAccountLike {
  type?: string;
  chainType?: string;
  address?: string;
  username?: string | null;
  walletClientType?: string;
  connectorType?: string;
  verifiedAt?: string | Date | number;
  latestVerifiedAt?: string | Date | number;
}

export interface AuthUserLike {
  id: string;
  email?: { address?: string };
  wallet?: { address?: string };
  twitter?: { username?: string | null };
  linkedAccounts?: LinkedAccountLike[];
}

export interface WalletLike {
  address?: string;
  walletAddress?: string;
  chainType?: string;
  walletClientType?: string;
  connectorType?: string;
  isEmbedded?: boolean;
  isLinkedAccount?: boolean;
  signerSource?: "live" | "linked" | "none";
  signerRef?: unknown;
  signTransaction?: (tx: import("@solana/web3.js").Transaction) => Promise<import("@solana/web3.js").Transaction>;
  signMessage?: (...args: unknown[]) => Promise<unknown>;
}

export type SignMessageFn = (
  input: { message: string },
  options?: { address?: string; uiOptions?: { showWalletUIs?: boolean } },
) => Promise<{ signature: string }>;

export interface PrivyBridgeSnapshot {
  ready: boolean;
  authenticated: boolean;
  user: AuthUserLike | null;
  wallets: WalletLike[];
  login: () => void;
  logout: () => Promise<void>;
  linkWallet: (chainType?: LinkWalletChainFilter | unknown) => void;
  unlinkWallet: (address: string) => Promise<void>;
  linkTwitter: () => void;
  getAccessToken: () => Promise<string | null>;
  signMessage: SignMessageFn;
  ensureSolanaWallet: () => Promise<string | null>;
}

interface AuthBridgeContextValue {
  ready: boolean;
  authenticated: boolean;
  user: AuthUserLike | null;
  wallets: WalletLike[];
  login: () => void;
  logout: () => Promise<void>;
  linkWallet: (chainType?: LinkWalletChainFilter | unknown) => void;
  unlinkWallet: (address: string) => Promise<void>;
  linkTwitter: () => void;
  getAccessToken: () => Promise<string | null>;
  signMessage: SignMessageFn;
  ensureSolanaWallet: () => Promise<string | null>;
  registerLoginComplete: (cb: () => void) => () => void;
  /** Shared cached TopNews username (deduplicates `/users/find/privy/:id` calls). */
  username: string | null;
  userId: string | null;
  usernameLoading: boolean;
  usernameMissing: boolean;
  emailMissing: boolean;
  setCachedUsername: (name: string | null, id?: string | null) => void;
  setEmailCompleted: () => void;
  resolveUsername: () => Promise<string | null>;
  /** Shared upvoted IDs set (deduplicates `/users/findProtected/:username` calls). */
  upvotedSubmissionIds: Set<string>;
  refreshUpvotedIds: () => Promise<Set<string>>;
  markItemUpvotedLocal: (id: string, upvoted: boolean) => void;
  markCommentUpvotedLocal: (id: string, upvoted: boolean) => void;
}

const UPVOTED_COMMENTS_KEY_PREFIX = "tn:upvotedComments:";
const USERNAME_CACHE_KEY_PREFIX = "tn:username:";
const MAX_STORED_UPVOTED_COMMENTS = 500;

function readStoredUpvotedComments(ownerId: string | null | undefined): string[] {
  if (!ownerId || typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`${UPVOTED_COMMENTS_KEY_PREFIX}${ownerId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && item.trim() && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
    return out.slice(-MAX_STORED_UPVOTED_COMMENTS);
  } catch {
    return [];
  }
}

function writeStoredUpvotedComments(ownerId: string | null | undefined, ids: string[]): void {
  if (!ownerId || typeof window === "undefined") return;
  try {
    const bounded = ids.slice(-MAX_STORED_UPVOTED_COMMENTS);
    localStorage.setItem(`${UPVOTED_COMMENTS_KEY_PREFIX}${ownerId}`, JSON.stringify(bounded));
  } catch {
    /* ignore storage quota errors */
  }
}

function clearAllStoredUpvotedComments(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(UPVOTED_COMMENTS_KEY_PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      localStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

function clearAllStoredUsernames(): void {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(USERNAME_CACHE_KEY_PREFIX)) keys.push(k);
    }
    for (const k of keys) {
      localStorage.removeItem(k);
    }
    localStorage.removeItem("username");
  } catch {
    /* ignore */
  }
}

function hasStoredPrivySession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const cachedUsername = localStorage.getItem("username");
    if (cachedUsername && cachedUsername !== "null" && cachedUsername.trim() !== "") {
      return true;
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(USERNAME_CACHE_KEY_PREFIX)) {
        const val = localStorage.getItem(key);
        if (val && val !== "null" && val.trim() !== "") {
          return true;
        }
      }
      if (key && key.startsWith("privy:")) {
        const val = localStorage.getItem(key);
        if (val && val !== "null" && val !== "false" && val !== "[]") {
          return true;
        }
      }
    }
  } catch {
    return false;
  }
  return false;
}

function readCachedUsername(privyUserId: string | null | undefined): string | null {
  if (!privyUserId || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${USERNAME_CACHE_KEY_PREFIX}${privyUserId}`);
    return raw && raw !== "null" && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writeCachedUsername(privyUserId: string | null | undefined, name: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (privyUserId) {
      const key = `${USERNAME_CACHE_KEY_PREFIX}${privyUserId}`;
      if (name) {
        localStorage.setItem(key, name);
      } else {
        localStorage.removeItem(key);
      }
    }
    if (!name) {
      localStorage.removeItem("username");
    }
  } catch {
    /* ignore */
  }
}

function isImmediateAuthRoute(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname || "/";
  return (
    p.startsWith("/a-rich-mans-news") ||
    p.startsWith("/profile") ||
    p.startsWith("/user/") ||
    p.startsWith("/user-submissions") ||
    p.startsWith("/user-comments") ||
    p.startsWith("/user-votes") ||
    p.startsWith("/messages") ||
    p.startsWith("/notifications") ||
    p.startsWith("/admin") ||
    p.startsWith("/crypto-profile-jobs")
  );
}

const AuthBridgeContext = createContext<AuthBridgeContextValue | null>(null);

export const AuthBridgeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const privyAppId = getResolvedPrivyAppId();
  const [hasStoredSession, setHasStoredSession] = useState<boolean>(
    () => Boolean(privyAppId) && hasStoredPrivySession(),
  );
  const [privyEnabled, setPrivyEnabled] = useState<boolean>(
    () => hasStoredSession && isImmediateAuthRoute(),
  );
  const pendingLogoutRef = useRef(false);
  const deferredHydrateCancelRef = useRef<(() => void) | null>(null);

  // On public read feeds (e.g. /crypto), defer hydrating the heavy Privy + Solana SDK (~2.6 MB)
  // until after first paint + idle (~1.8s) or first user interaction, so mobile renders headlines
  // immediately with zero main-thread or bandwidth contention.
  useEffect(() => {
    if (!hasStoredSession || privyEnabled) {
      deferredHydrateCancelRef.current = null;
      return;
    }
    let cancelled = false;
    let idleId: number | null = null;
    let timerId: number | null = null;
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const cleanupListeners = () => {
      window.removeEventListener("pointerdown", enableNow);
      window.removeEventListener("keydown", enableNow);
    };
    const cancelPendingHydration = () => {
      cancelled = true;
      cleanupListeners();
      if (idleId !== null) {
        w.cancelIdleCallback?.(idleId);
        idleId = null;
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };
    const enableNow = () => {
      if (cancelled || pendingLogoutRef.current) return;
      cancelPendingHydration();
      setPrivyEnabled(true);
    };
    deferredHydrateCancelRef.current = cancelPendingHydration;
    window.addEventListener("pointerdown", enableNow, { passive: true, once: true });
    window.addEventListener("keydown", enableNow, { passive: true, once: true });
    timerId = window.setTimeout(() => {
      if (cancelled || pendingLogoutRef.current) return;
      if (typeof w.requestIdleCallback === "function") {
        idleId = w.requestIdleCallback(enableNow, { timeout: 1200 });
      } else {
        enableNow();
      }
    }, 1800);
    return () => {
      cancelPendingHydration();
      if (deferredHydrateCancelRef.current === cancelPendingHydration) {
        deferredHydrateCancelRef.current = null;
      }
    };
  }, [hasStoredSession, privyEnabled]);
  const [privyReady, setPrivyReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState<AuthUserLike | null>(null);
  const [wallets, setWallets] = useState<WalletLike[]>([]);
  const [username, setUsername] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [usernameLoading, setUsernameLoading] = useState(false);
  const [usernameMissing, setUsernameMissing] = useState(false);
  const [emailMissing, setEmailMissing] = useState(false);
  const [upvotedSubmissionIds, setUpvotedSubmissionIds] = useState<Set<string>>(() => new Set());

  // When Privy is not enabled (no stored session), expose ready=true & authenticated=false
  // immediately so auth-gated pages show Sign In UI instead of deadlocking on Loading.
  const ready = privyEnabled ? privyReady : !hasStoredSession;

  const ownerIdRef = useRef<string | null>(null);
  ownerIdRef.current = user?.id ?? null;

  const pendingLoginRef = useRef(false);
  const pendingLinkActionRef = useRef<
    | { type: "wallet"; chainType?: LinkWalletChainFilter | unknown }
    | { type: "twitter" }
    | null
  >(null);
  const loginCompleteCallbacksRef = useRef<Set<() => void>>(new Set());
  const actionsRef = useRef<{
    login: () => void;
    logout: () => Promise<void>;
    linkWallet: (chainType?: LinkWalletChainFilter | unknown) => void;
    unlinkWallet: (address: string) => Promise<void>;
    linkTwitter: () => void;
    getAccessToken: () => Promise<string | null>;
    signMessage: SignMessageFn;
    ensureSolanaWallet: () => Promise<string | null>;
  }>({
    login: () => {},
    logout: async () => {},
    linkWallet: () => {},
    unlinkWallet: async () => {
      throw new Error("Wallet unlink unavailable while loading auth");
    },
    linkTwitter: () => {},
    getAccessToken: async () => null,
    signMessage: async () => {
      throw new Error("Wallet not connected");
    },
    ensureSolanaWallet: async () => null,
  });

  const upvotedFetchPromiseRef = useRef<Promise<Set<string>> | null>(null);
  const usernameFetchPromiseRef = useRef<Promise<string | null> | null>(null);
  const authGenRef = useRef(0);
  const prevUserIdRef = useRef<string | null>(null);
  const upvotedRef = useRef<Set<string>>(upvotedSubmissionIds);
  upvotedRef.current = upvotedSubmissionIds;

  const handlePrivySync = useCallback((snapshot: PrivyBridgeSnapshot) => {
    actionsRef.current = {
      login: snapshot.login,
      logout: snapshot.logout,
      linkWallet: snapshot.linkWallet,
      unlinkWallet: snapshot.unlinkWallet,
      linkTwitter: snapshot.linkTwitter,
      getAccessToken: snapshot.getAccessToken,
      signMessage: snapshot.signMessage,
      ensureSolanaWallet: snapshot.ensureSolanaWallet,
    };
    setPrivyReady(snapshot.ready);

    // If logout() was invoked while Privy was still hydrating (or before Privy mounted),
    // complete Privy logout as soon as Privy becomes ready and never let cookie/IndexedDB
    // state re-hydrate into React state.
    if (pendingLogoutRef.current) {
      if (!snapshot.ready) {
        return;
      }
      pendingLogoutRef.current = false;
      pendingLoginRef.current = false;
      pendingLinkActionRef.current = null;
      authGenRef.current += 1;
      prevUserIdRef.current = null;
      usernameFetchPromiseRef.current = null;
      upvotedFetchPromiseRef.current = null;
      if (snapshot.authenticated) {
        void snapshot.logout().catch(() => {
          /* ignore deferred logout error */
        });
        return;
      }
    }

    const nextUserId = snapshot.authenticated ? (snapshot.user?.id ?? null) : null;
    if (nextUserId !== prevUserIdRef.current) {
      const switchedAccounts = Boolean(
        prevUserIdRef.current && nextUserId && prevUserIdRef.current !== nextUserId,
      );
      prevUserIdRef.current = nextUserId;
      authGenRef.current += 1;
      usernameFetchPromiseRef.current = null;
      upvotedFetchPromiseRef.current = null;
      if (switchedAccounts) {
        clearProtocolSessionCaches();
        clearRichMansGrantCache();
        clearAllStoredUsernames();
        setUsername(null);
        setUserId(null);
        setUsernameLoading(false);
        setUsernameMissing(false);
        setEmailMissing(false);
        setUpvotedSubmissionIds(new Set());
      }
    }

    setAuthenticated(snapshot.authenticated);
    setUser((prev) => {
      const prevAccounts = prev?.linkedAccounts ?? [];
      const nextAccounts = snapshot.user?.linkedAccounts ?? [];
      const sameAccounts =
        prevAccounts.length === nextAccounts.length &&
        prevAccounts.every(
          (a, i) =>
            a.type === nextAccounts[i]?.type &&
            a.address === nextAccounts[i]?.address &&
            a.username === nextAccounts[i]?.username &&
            a.chainType === nextAccounts[i]?.chainType &&
            a.walletClientType === nextAccounts[i]?.walletClientType,
        );
      if (
        prev?.id === snapshot.user?.id &&
        prev?.email?.address === snapshot.user?.email?.address &&
        prev?.wallet?.address === snapshot.user?.wallet?.address &&
        prev?.twitter?.username === snapshot.user?.twitter?.username &&
        sameAccounts
      ) {
        return prev;
      }
      return snapshot.user;
    });
    setWallets((prev) => {
      if (
        prev.length === snapshot.wallets.length &&
        prev.every(
          (w, i) =>
            w.address === snapshot.wallets[i]?.address &&
            w.chainType === snapshot.wallets[i]?.chainType &&
            w.walletClientType === snapshot.wallets[i]?.walletClientType &&
            w.connectorType === snapshot.wallets[i]?.connectorType &&
            w.isEmbedded === snapshot.wallets[i]?.isEmbedded &&
            w.signerSource === snapshot.wallets[i]?.signerSource &&
            w.signerRef === snapshot.wallets[i]?.signerRef &&
            Boolean(w.signTransaction) === Boolean(snapshot.wallets[i]?.signTransaction) &&
            Boolean(w.signMessage) === Boolean(snapshot.wallets[i]?.signMessage),
        )
      ) {
        return prev;
      }
      return snapshot.wallets;
    });

    if (snapshot.ready && pendingLoginRef.current) {
      pendingLoginRef.current = false;
      if (!snapshot.authenticated) {
        snapshot.login();
      }
    }

    if (snapshot.ready && pendingLinkActionRef.current) {
      const queued = pendingLinkActionRef.current;
      pendingLinkActionRef.current = null;
      if (snapshot.authenticated) {
        if (queued.type === "wallet") {
          snapshot.linkWallet(queued.chainType);
        } else {
          snapshot.linkTwitter();
        }
      } else {
        snapshot.login();
      }
    }
  }, []);

  const handleLoginComplete = useCallback(() => {
    loginCompleteCallbacksRef.current.forEach((cb) => {
      try {
        cb();
      } catch {
        /* ignore subscriber errors */
      }
    });
  }, []);

  const login = useCallback(() => {
    if (!privyAppId) return;
    pendingLogoutRef.current = false;
    if (!privyEnabled) {
      pendingLoginRef.current = true;
      setPrivyEnabled(true);
      return;
    }
    if (!privyReady) {
      pendingLoginRef.current = true;
      return;
    }
    actionsRef.current.login();
  }, [privyAppId, privyEnabled, privyReady]);

  const logout = useCallback(async () => {
    authGenRef.current += 1;
    prevUserIdRef.current = null;
    usernameFetchPromiseRef.current = null;
    upvotedFetchPromiseRef.current = null;
    pendingLoginRef.current = false;
    pendingLinkActionRef.current = null;
    deferredHydrateCancelRef.current?.();
    setHasStoredSession(false);

    if (!privyReady) {
      pendingLogoutRef.current = true;
    } else {
      pendingLogoutRef.current = false;
    }

    try {
      if (privyEnabled && privyReady) {
        await actionsRef.current.logout();
      }
    } finally {
      try {
        const privyKeys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith("privy:")) privyKeys.push(k);
        }
        for (const k of privyKeys) {
          localStorage.removeItem(k);
        }
      } catch {
        /* ignore */
      }
      clearProtocolSessionCaches();
      clearAllStoredUpvotedComments();
      clearRichMansGrantCache();
      clearAllStoredUsernames();
      try {
        localStorage.removeItem("SelectedUser");
        localStorage.removeItem("selectedItem");
        localStorage.removeItem("selectedJob");
        localStorage.removeItem("selectedCommentIn");
        localStorage.removeItem("tnCommentCategory");
        localStorage.removeItem("tnItemPathPrefix");
        sessionStorage.removeItem("hasReloaded");
      } catch {
        /* ignore */
      }
      setUsername(null);
      setUserId(null);
      setUsernameLoading(false);
      setUsernameMissing(false);
      setEmailMissing(false);
      setUpvotedSubmissionIds(new Set());
      setAuthenticated(false);
      setUser(null);
      setWallets([]);
    }
  }, [privyEnabled, privyReady]);

  const linkWallet = useCallback(
    (chainType?: LinkWalletChainFilter | unknown) => {
      if (!privyAppId) return;
      if (!privyEnabled) {
        pendingLinkActionRef.current = { type: "wallet", chainType };
        setPrivyEnabled(true);
        return;
      }
      if (!privyReady) {
        pendingLinkActionRef.current = { type: "wallet", chainType };
        return;
      }
      actionsRef.current.linkWallet(chainType);
    },
    [privyAppId, privyEnabled, privyReady],
  );

  const unlinkWallet = useCallback(
    async (address: string) => {
      if (!privyAppId || !privyEnabled || !privyReady) {
        throw new Error("Authentication not ready yet.");
      }
      await actionsRef.current.unlinkWallet(address);
    },
    [privyAppId, privyEnabled, privyReady],
  );

  const linkTwitter = useCallback(() => {
    if (!privyAppId) return;
    if (!privyEnabled) {
      pendingLinkActionRef.current = { type: "twitter" };
      setPrivyEnabled(true);
      return;
    }
    if (!privyReady) {
      pendingLinkActionRef.current = { type: "twitter" };
      return;
    }
    actionsRef.current.linkTwitter();
  }, [privyAppId, privyEnabled, privyReady]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!privyEnabled || !privyReady) return null;
    return actionsRef.current.getAccessToken();
  }, [privyEnabled, privyReady]);

  const signMessage: SignMessageFn = useCallback(async (input, options) => {
    return actionsRef.current.signMessage(input, options);
  }, []);

  const ensureSolanaWallet = useCallback(async (): Promise<string | null> => {
    if (!privyEnabled || !privyReady) return null;
    return actionsRef.current.ensureSolanaWallet();
  }, [privyEnabled, privyReady]);

  const registerLoginComplete = useCallback((cb: () => void) => {
    loginCompleteCallbacksRef.current.add(cb);
    return () => {
      loginCompleteCallbacksRef.current.delete(cb);
    };
  }, []);

  const setCachedUsername = useCallback((name: string | null, id?: string | null) => {
    const clean = name && name !== "null" && name.trim() ? name.trim() : null;
    setUsername(clean);
    if (id !== undefined) {
      setUserId(id ? String(id) : null);
    }
    setUsernameMissing(false);
    writeCachedUsername(ownerIdRef.current, clean);
  }, []);

  const setEmailCompleted = useCallback(() => {
    setEmailMissing(false);
  }, []);

  const resolveUsername = useCallback(async (): Promise<string | null> => {
    const privyId = user?.id;
    if (!authenticated || !privyId) {
      return null;
    }
    if (usernameFetchPromiseRef.current) {
      return usernameFetchPromiseRef.current;
    }
    const gen = authGenRef.current;
    let p: Promise<string | null> | null = null;
    p = (async () => {
      setUsernameLoading(true);
      try {
        const token = await actionsRef.current.getAccessToken();
        if (authGenRef.current !== gen) return null;
        if (!token) return readCachedUsername(privyId);
        const res = await apiFetch("/users/me", { token });
        if (authGenRef.current !== gen) return null;
        if (res.ok) {
          const rawText = await res.text();
          if (authGenRef.current !== gen) return null;
          const doc = (rawText ? JSON.parse(rawText) : null) as {
            id?: string;
            username?: string;
            email?: string;
            upvotedSubmissions?: unknown[];
          } | null;
          const fetched = String(doc?.username || "").trim();
          const fetchedEmail = String(doc?.email || "").trim();
          if (doc?.id) setUserId(String(doc.id));
          if (Array.isArray(doc?.upvotedSubmissions)) {
            const merged = new Set<string>(doc.upvotedSubmissions.map((id) => String(id)));
            for (const cid of readStoredUpvotedComments(privyId)) {
              merged.add(cid);
            }
            setUpvotedSubmissionIds(merged);
          }
          if (fetched) {
            setCachedUsername(fetched, doc?.id ? String(doc.id) : undefined);
            setEmailMissing(!fetchedEmail);
            return fetched;
          }
          // Clear stale cached username BEFORE setting usernameMissing so
          // mandatory onboarding (`usernameMissing && !username`) is never blocked.
          setCachedUsername(null, null);
          setEmailMissing(false);
          setUsernameMissing(true);
          return null;
        }
        // Transient error (5xx / 429 / 401): do NOT force account creation popup for existing users.
        return authGenRef.current === gen ? readCachedUsername(privyId) : null;
      } catch {
        return authGenRef.current === gen ? readCachedUsername(privyId) : null;
      } finally {
        if (authGenRef.current === gen) {
          setUsernameLoading(false);
        }
        if (usernameFetchPromiseRef.current === p) {
          usernameFetchPromiseRef.current = null;
        }
      }
    })();
    usernameFetchPromiseRef.current = p;
    return p;
  }, [authenticated, user?.id, setCachedUsername]);

  // Fetch self profile + upvoted IDs once whenever authenticated user changes.
  useEffect(() => {
    const currentUserId = authenticated ? (user?.id ?? null) : null;
    if (currentUserId !== prevUserIdRef.current) {
      prevUserIdRef.current = currentUserId;
      authGenRef.current += 1;
      usernameFetchPromiseRef.current = null;
      upvotedFetchPromiseRef.current = null;
    }
    if (authenticated && user?.id) {
      const cached = readCachedUsername(user.id);
      if (cached) {
        setUsername((prev) => prev ?? cached);
      }
      const storedComments = readStoredUpvotedComments(user.id);
      if (storedComments.length > 0) {
        setUpvotedSubmissionIds((prev) => {
          const next = new Set(prev);
          for (const cid of storedComments) next.add(cid);
          return next;
        });
      }
      void resolveUsername();
    } else if (!authenticated && privyReady) {
      setUsername(null);
      setUserId(null);
      setUsernameLoading(false);
      setUsernameMissing(false);
      setEmailMissing(false);
      setUpvotedSubmissionIds(new Set());
      clearProtocolSessionCaches();
      clearRichMansGrantCache();
      clearAllStoredUsernames();
    }
  }, [authenticated, user?.id, privyReady, resolveUsername]);

  const refreshUpvotedIds = useCallback(async (): Promise<Set<string>> => {
    if (!authenticated) {
      const empty = new Set<string>();
      setUpvotedSubmissionIds(empty);
      return empty;
    }
    if (upvotedFetchPromiseRef.current) {
      return upvotedFetchPromiseRef.current;
    }
    const gen = authGenRef.current;
    const ownerIdAtStart = ownerIdRef.current;
    let p: Promise<Set<string>> | null = null;
    p = (async () => {
      try {
        const token = await actionsRef.current.getAccessToken();
        if (authGenRef.current !== gen) return new Set<string>();
        if (!token) return upvotedRef.current;
        const res = await apiFetch("/users/me", { method: "GET", token });
        if (authGenRef.current !== gen) return new Set<string>();
        if (!res.ok) throw new Error(`Error: ${res.status}`);
        const data = (await res.json()) as { upvotedSubmissions?: unknown[] } | null;
        if (authGenRef.current !== gen) return new Set<string>();
        const ids = Array.isArray(data?.upvotedSubmissions)
          ? data.upvotedSubmissions.map((id) => String(id))
          : [];
        const next = new Set(ids);
        for (const cid of readStoredUpvotedComments(ownerIdAtStart)) {
          next.add(cid);
        }
        setUpvotedSubmissionIds(next);
        return next;
      } catch {
        return authGenRef.current === gen ? upvotedRef.current : new Set<string>();
      } finally {
        if (upvotedFetchPromiseRef.current === p) {
          upvotedFetchPromiseRef.current = null;
        }
      }
    })();
    upvotedFetchPromiseRef.current = p;
    return p;
  }, [authenticated]);

  const markItemUpvotedLocal = useCallback((id: string, upvoted: boolean) => {
    setUpvotedSubmissionIds((prev) => {
      const next = new Set(prev);
      if (upvoted) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const markCommentUpvotedLocal = useCallback((id: string, upvoted: boolean) => {
    const ownerId = ownerIdRef.current;
    if (ownerId) {
      const existing = readStoredUpvotedComments(ownerId).filter((x) => x !== id);
      if (upvoted) existing.push(id);
      writeStoredUpvotedComments(ownerId, existing);
    }
    setUpvotedSubmissionIds((prev) => {
      const next = new Set(prev);
      if (upvoted) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const value = useMemo<AuthBridgeContextValue>(
    () => ({
      ready,
      authenticated,
      user,
      wallets,
      login,
      logout,
      linkWallet,
      unlinkWallet,
      linkTwitter,
      getAccessToken,
      signMessage,
      ensureSolanaWallet,
      registerLoginComplete,
      username,
      userId,
      usernameLoading,
      usernameMissing,
      emailMissing,
      setCachedUsername,
      setEmailCompleted,
      resolveUsername,
      upvotedSubmissionIds,
      refreshUpvotedIds,
      markItemUpvotedLocal,
      markCommentUpvotedLocal,
    }),
    [
      ready,
      authenticated,
      user,
      wallets,
      login,
      logout,
      linkWallet,
      unlinkWallet,
      linkTwitter,
      getAccessToken,
      signMessage,
      ensureSolanaWallet,
      registerLoginComplete,
      username,
      userId,
      usernameLoading,
      usernameMissing,
      emailMissing,
      setCachedUsername,
      setEmailCompleted,
      resolveUsername,
      upvotedSubmissionIds,
      refreshUpvotedIds,
      markItemUpvotedLocal,
      markCommentUpvotedLocal,
    ],
  );

  return (
    <AuthBridgeContext.Provider value={value}>
      {privyEnabled && privyAppId ? (
        <Suspense fallback={null}>
          <PrivyAuthMount
            appId={privyAppId}
            onSync={handlePrivySync}
            onLoginComplete={handleLoginComplete}
          />
        </Suspense>
      ) : null}
      {children}
    </AuthBridgeContext.Provider>
  );
};

function useAuthBridge(): AuthBridgeContextValue {
  const ctx = useContext(AuthBridgeContext);
  if (!ctx) {
    throw new Error("useAuthBridge must be used within AuthBridgeProvider");
  }
  return ctx;
}

/** Drop-in deferred replacement for `@privy-io/react-auth` `usePrivy()`. */
export function usePrivy() {
  const {
    ready,
    authenticated,
    user,
    login,
    logout,
    linkWallet,
    unlinkWallet,
    linkTwitter,
    getAccessToken,
  } = useAuthBridge();
  return {
    ready,
    authenticated,
    user,
    login,
    logout,
    linkWallet,
    unlinkWallet,
    linkTwitter,
    getAccessToken,
  };
}

/** Drop-in deferred replacement for `@privy-io/react-auth` `useWallets()`. */
export function useWallets() {
  const { wallets, ensureSolanaWallet } = useAuthBridge();
  return { wallets, ensureSolanaWallet };
}

/** Drop-in deferred replacement for `@privy-io/react-auth` `useSignMessage()`. */
export function useSignMessage() {
  const { signMessage } = useAuthBridge();
  return { signMessage };
}

/** Drop-in deferred replacement for `@privy-io/react-auth` `useLogin()`. */
export function useLogin(callbacks?: { onComplete?: () => void }) {
  const { login, registerLoginComplete } = useAuthBridge();
  const cbRef = useRef(callbacks?.onComplete);
  cbRef.current = callbacks?.onComplete;
  const hasOnComplete = Boolean(callbacks?.onComplete);

  useEffect(() => {
    if (!hasOnComplete) return;
    return registerLoginComplete(() => {
      cbRef.current?.();
    });
  }, [registerLoginComplete, hasOnComplete]);

  return { login };
}

/** Shared viewer profile & upvoted items state (replaces duplicate per-component API calls). */
export function useViewerSession() {
  const {
    username,
    userId,
    usernameLoading,
    usernameMissing,
    emailMissing,
    setCachedUsername,
    setEmailCompleted,
    resolveUsername,
    upvotedSubmissionIds,
    refreshUpvotedIds,
    markItemUpvotedLocal,
    markCommentUpvotedLocal,
  } = useAuthBridge();
  return {
    username,
    userId,
    usernameLoading,
    usernameMissing,
    emailMissing,
    setCachedUsername,
    setEmailCompleted,
    resolveUsername,
    upvotedSubmissionIds,
    refreshUpvotedIds,
    markItemUpvotedLocal,
    markCommentUpvotedLocal,
  };
}
