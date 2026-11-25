import { Component, lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { HubSlugReplaceRedirect } from "./components/HubSlugReplaceRedirect";
import { RichMansNftGate } from "./components/RichMansNftGate";
import { CATEGORY_INSTANCES, LEGACY_CATEGORY_REDIRECTS } from "./lib/categoryInstances";

function maybeGateCategory(categoryKey: string, element: ReactNode): ReactNode {
  if (categoryKey === "a-rich-mans-news") {
    return <RichMansNftGate>{element}</RichMansNftGate>;
  }
  return element;
}

class RouteErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(err: unknown) {
    const msg = err instanceof Error ? err.message : String(err ?? "");
    if (/dynamically imported module|Failed to fetch|Loading chunk/i.test(msg)) {
      const key = "tn_chunk_reload_at";
      const last = Number(sessionStorage.getItem(key) || "0");
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 24, fontFamily: "Verdana, Geneva, sans-serif", fontSize: 13 }}>
          <p>This page updated in the background.</p>
          <button type="button" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const TopNewsNetwork = lazy(() => import("./pages/TopNewsNetwork"));
const DenizenSection = lazy(() => import("./pages/DenizenSection"));
const DegenSection = lazy(() => import("./pages/DegenSection"));
const CategoryInstancePage = lazy(() => import("./pages/CategoryInstancePage"));
const CryptoProfile = lazy(() => import("./pages/cryptoProfile"));
const CryptoUser = lazy(() => import("./pages/cryptoUser"));
const CryptoCommentSelected = lazy(() => import("./pages/cryptoCommentSelected"));
const CryptoReplySelected = lazy(() => import("./pages/cryptoReplySelected"));
const CryptoNewsItemShell = lazy(() => import("./pages/CryptoNewsItemShell"));
const CategoryJobSelectedPage = lazy(() => import("./pages/CategoryJobSelectedPage"));
const CryptoUserSubmissions = lazy(() => import("./pages/cryptoUserSubmissions"));
const CryptoUserComments = lazy(() => import("./pages/cryptoUserComments"));
const CryptoUserVotes = lazy(() => import("./pages/cryptoUserVotes"));
const CryptoProfileJobs = lazy(() => import("./pages/cryptoProfileJobs"));
const AINewsItem = lazy(() => import("./pages/aiNewsItem"));

function App() {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<div style={{ padding: 16 }}>Loading...</div>}>
        <Routes>
        <Route path="/" element={<TopNewsNetwork />} />
        <Route path="/denizen" element={<DenizenSection />} />
        <Route path="/degen" element={<DegenSection />} />
        <Route path="/angel" element={<Navigate to="/denizen" replace />} />
        <Route path="/demon" element={<Navigate to="/degen" replace />} />

        {LEGACY_CATEGORY_REDIRECTS.map(({ from, to }) => (
          <Route key={from} path={from} element={<Navigate to={to} replace />} />
        ))}

        <Route
          path="/podcasts/*"
          element={
            <HubSlugReplaceRedirect
              fromPrefix="/podcasts"
              toPrefix="/depin"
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
        <Route path="/crypto-profile-jobs" element={<CryptoProfileJobs />} />

        {CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-csel`}
            path={`${inst.pathPrefix}/comments/selected/:id`}
            element={maybeGateCategory(inst.categoryKey, <CryptoCommentSelected />)}
          />
        ))}
        {CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-crep`}
            path={`${inst.pathPrefix}/comments/reply/:id`}
            element={maybeGateCategory(inst.categoryKey, <CryptoReplySelected />)}
          />
        ))}

        {CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-item`}
            path={`${inst.pathPrefix}/item/:id`}
            element={maybeGateCategory(
              inst.categoryKey,
              inst.categoryKey === "AI" ? (
                <AINewsItem />
              ) : (
                <CryptoNewsItemShell categoryKey={inst.categoryKey} />
              ),
            )}
          />
        ))}
        {CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={`${inst.pathPrefix}-jobs-selected`}
            path={`${inst.pathPrefix}/jobs-selected`}
            element={maybeGateCategory(inst.categoryKey, <CategoryJobSelectedPage />)}
          />
        ))}

        <Route path="/user/:id" element={<CryptoUser />} />
        <Route path="/user-comments" element={<CryptoUserComments />} />
        <Route path="/user-submissions" element={<CryptoUserSubmissions />} />
        <Route path="/user-votes" element={<CryptoUserVotes />} />

        {CATEGORY_INSTANCES.map((inst) => (
          <Route
            key={inst.pathPrefix}
            path={`${inst.pathPrefix}/*`}
            element={maybeGateCategory(inst.categoryKey, <CategoryInstancePage />)}
          />
        ))}

        <Route path="*" element={<TopNewsNetwork />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
}

export default App;
