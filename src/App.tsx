import { Component, lazy, Suspense, useEffect, type ErrorInfo, type ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { HubSlugReplaceRedirect } from "./components/HubSlugReplaceRedirect";
import { CATEGORY_INSTANCES, LEGACY_CATEGORY_REDIRECTS } from "./lib/categoryInstances";
import TopNewsNetwork from "./pages/TopNewsNetwork";
import CategoryInstancePage from "./pages/CategoryInstancePage";

const RichMansNftGate = lazy(() =>
  import("./components/RichMansNftGate").then((m) => ({ default: m.RichMansNftGate })),
);

const PUBLIC_CATEGORY_INSTANCES = CATEGORY_INSTANCES.filter(
  (inst) => inst.categoryKey !== "a-rich-mans-news",
);

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /dynamically imported module|Importing a module script failed|Failed to fetch|Loading chunk|ChunkLoadError/i.test(
    msg,
  );
}

class RouteErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { hasError: boolean; isChunkError: boolean }
> {
  state = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(err: unknown) {
    return { hasError: true, isChunkError: isChunkLoadError(err) };
  }

  componentDidCatch(err: unknown, info: ErrorInfo) {
    console.error("[RouteErrorBoundary] Route render error:", err, info);
    if (isChunkLoadError(err)) {
      const key = "tn_chunk_reload_at";
      try {
        const last = Number(sessionStorage.getItem(key) || "0");
        if (Date.now() - last > 15_000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
        }
      } catch {
        /* ignore restricted storage */
      }
    }
  }

  componentDidUpdate(prevProps: { children: ReactNode; resetKey: string }) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 24, fontFamily: "Verdana, Geneva, sans-serif", fontSize: 13 }}>
          <p>
            {this.state.isChunkError
              ? "This page updated in the background."
              : "Something went wrong loading this page."}
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            {!this.state.isChunkError && (
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, isChunkError: false })}
              >
                Try again
              </button>
            )}
            <button type="button" onClick={() => window.location.reload()}>
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const HubSectionPage = lazy(() => import("./pages/HubSectionPage"));
const CryptoProfile = lazy(() => import("./pages/cryptoProfile"));
const CryptoUser = lazy(() => import("./pages/cryptoUser"));
const CommentReplyPage = lazy(() => import("./pages/CommentReplyPage"));
const CategoryItemPage = lazy(() => import("./pages/CategoryItemPage"));
const CategoryJobSelectedPage = lazy(() => import("./pages/CategoryJobSelectedPage"));
const CryptoUserSubmissions = lazy(() => import("./pages/cryptoUserSubmissions"));
const CryptoUserComments = lazy(() => import("./pages/cryptoUserComments"));
const CryptoUserVotes = lazy(() => import("./pages/cryptoUserVotes"));
const CryptoProfileJobs = lazy(() => import("./pages/cryptoProfileJobs"));
const MessagesPage = lazy(() => import("./pages/MessagesPage"));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage"));
const LeaderboardPage = lazy(() => import("./pages/LeaderboardPage"));
const TopAcrossHubsPage = lazy(() => import("./pages/TopAcrossHubsPage"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
const PrizePoolsPage = lazy(() => import("./pages/PrizePoolsPage"));
const HumanityCallbackPage = lazy(() => import("./pages/HumanityCallbackPage"));
const TermsPage = lazy(() => import("./pages/TermsPage"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage"));

const FTDP_SENSITIVE_ROUTE_RE =
  /^\/(profile|admin|humanity|a-rich-mans-news|messages|notifications|user-votes|user-comments|crypto-profile-jobs)(\/|$)/i;
const FTDP_OPT_OUT_KEY = "tn_ftdp_opt_out";

function isFtdpOptedOutClient(): boolean {
  try {
    if (typeof navigator !== "undefined") {
      const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
      if (nav.globalPrivacyControl === true) return true;
      if (nav.doNotTrack === "1" || nav.doNotTrack === "yes") return true;
    }
    if (typeof window !== "undefined") {
      const win = window as Window & {
        doNotTrack?: string;
        __tnIsFtdpOptedOut?: () => boolean;
      };
      if (win.doNotTrack === "1") return true;
      if (typeof win.__tnIsFtdpOptedOut === "function" && win.__tnIsFtdpOptedOut()) return true;
      const raw = win.localStorage?.getItem(FTDP_OPT_OUT_KEY);
      if (raw === "1" || raw === "true") return true;
    }
  } catch {
    /* fail open on storage read error only if no browser privacy signal was set */
  }
  return false;
}

function LegacyCategoryRedirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={`${to}${search}${hash}`} replace />;
}

function App() {
  const location = useLocation();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as Window & {
      __tnSyncFtdpConsent?: (pathname: string) => void;
      __tnSyncAnalyticsRoute?: (pathname: string) => void;
      FTDP?: { setConsent?: (flags: string) => void };
    };
    if (typeof win.__tnSyncFtdpConsent === "function") {
      win.__tnSyncFtdpConsent(location.pathname);
    } else if (typeof win.FTDP?.setConsent === "function") {
      const shouldDisable =
        isFtdpOptedOutClient() || FTDP_SENSITIVE_ROUTE_RE.test(location.pathname || "/");
      win.FTDP.setConsent(shouldDisable ? "0" : "15");
    }
    if (typeof win.__tnSyncAnalyticsRoute === "function") {
      win.__tnSyncAnalyticsRoute(location.pathname);
    }
  }, [location.pathname]);
  return (
    <RouteErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<div style={{ padding: 16 }}>Loading...</div>}>
        <Routes>
        <Route path="/" element={<TopNewsNetwork />} />
        <Route path="/denizen" element={<HubSectionPage hub="denizen" />} />
        <Route path="/degen" element={<HubSectionPage hub="degen" />} />
        <Route path="/angel" element={<LegacyCategoryRedirect to="/denizen" />} />
        <Route path="/demon" element={<LegacyCategoryRedirect to="/degen" />} />

        {LEGACY_CATEGORY_REDIRECTS.map(({ from, to }) => (
          <Route key={from} path={from} element={<LegacyCategoryRedirect to={to} />} />
        ))}

        <Route
          path="/depin/*"
          element={
            <HubSlugReplaceRedirect
              fromPrefix="/depin"
              toPrefix="/podcasts"
            />
          }
        />

        <Route
          path="/denizen/ai-hollywood/*"
          element={
            <HubSlugReplaceRedirect
              fromPrefix="/denizen/ai-hollywood"
              toPrefix="/denizen/travel-destinations"
            />
          }
        />

        <Route
          path="/denizen/longevity/*"
          element={
            <HubSlugReplaceRedirect
              fromPrefix="/denizen/longevity"
              toPrefix="/denizen/health-and-fitness"
            />
          }
        />

        <Route
          path="/denizen/lo-fi-music/*"
          element={
            <HubSlugReplaceRedirect
              fromPrefix="/denizen/lo-fi-music"
              toPrefix="/denizen/health-and-fitness"
            />
          }
        />

        <Route
          path="/degen/psychedelics/*"
          element={
            <HubSlugReplaceRedirect
              fromPrefix="/degen/psychedelics"
              toPrefix="/degen/psychedelia"
            />
          }
        />

        <Route path="/profile" element={<CryptoProfile />} />
        <Route path="/profile/badges" element={<CryptoProfile />} />
        <Route path="/profile/messages" element={<CryptoProfile />} />
        <Route path="/profile/humanity-callback" element={<HumanityCallbackPage />} />
        <Route path="/crypto-profile-jobs" element={<CryptoProfileJobs />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/messages/:username" element={<MessagesPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/leaders" element={<LeaderboardPage />} />
        <Route path="/top" element={<TopAcrossHubsPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/pools" element={<PrizePoolsPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/admin" element={<AdminPage />} />

        {/* Single layout route for A Rich Man's News so navigating board -> item -> reply
            never remounts RichMansNftGate or flickers the splash screen. */}
        <Route
          path="/a-rich-mans-news"
          element={
            <RichMansNftGate>
              <Outlet />
            </RichMansNftGate>
          }
        >
          <Route path="comments/selected/:id" element={<CommentReplyPage />} />
          <Route path="comments/reply/:id" element={<CommentReplyPage isReply />} />
          <Route path="item/:id" element={<CategoryItemPage categoryKey="a-rich-mans-news" />} />
          <Route path="jobs-selected" element={<CategoryJobSelectedPage />} />
          <Route index element={<CategoryInstancePage />} />
          <Route path="*" element={<CategoryInstancePage />} />
        </Route>

        {PUBLIC_CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-csel`}
            path={`${inst.pathPrefix}/comments/selected/:id`}
            element={<CommentReplyPage />}
          />
        ))}
        {PUBLIC_CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-crep`}
            path={`${inst.pathPrefix}/comments/reply/:id`}
            element={<CommentReplyPage isReply />}
          />
        ))}

        {PUBLIC_CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-item`}
            path={`${inst.pathPrefix}/item/:id`}
            element={<CategoryItemPage categoryKey={inst.categoryKey} />}
          />
        ))}
        {PUBLIC_CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-jobs-selected`}
            path={`${inst.pathPrefix}/jobs-selected`}
            element={<CategoryJobSelectedPage />}
          />
        ))}

        <Route path="/user/:id" element={<CryptoUser />} />
        <Route path="/user-comments" element={<CryptoUserComments />} />
        <Route path="/user-submissions" element={<CryptoUserSubmissions />} />
        <Route path="/user-votes" element={<CryptoUserVotes />} />

        {PUBLIC_CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={inst.pathPrefix}
            path={`${inst.pathPrefix}/*`}
            element={<CategoryInstancePage />}
          />
        ))}

        <Route path="*" element={<TopNewsNetwork />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
}

export default App;
