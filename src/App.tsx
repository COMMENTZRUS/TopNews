import "./App.css";
import "../public/news.css";
import { Navigate, Route, Routes } from "react-router-dom";
import TopNewsNetwork from "./pages/TopNewsNetwork";
import DenizenSection from "./pages/DenizenSection";
import DegenSection from "./pages/DegenSection";
import CategoryInstancePage from "./pages/CategoryInstancePage";
import CryptoProfile from "./pages/cryptoProfile";
import CryptoUser from "./pages/cryptoUser";
import CryptoCommentSelected from "./pages/cryptoCommentSelected";
import CryptoReplySelected from "./pages/cryptoReplySelected";
import CryptoNewsItemShell from "./pages/CryptoNewsItemShell";
import CategoryJobSelectedPage from "./pages/CategoryJobSelectedPage";
import CryptoUserSubmissions from "./pages/cryptoUserSubmissions";
import CryptoUserComments from "./pages/cryptoUserComments";
import CryptoUserVotes from "./pages/cryptoUserVotes";
import CryptoProfileJobs from "./pages/cryptoProfileJobs";
import AINewsItem from "./pages/aiNewsItem";
import { CATEGORY_INSTANCES, LEGACY_CATEGORY_REDIRECTS } from "./lib/categoryInstances";

function App() {
  return (
    <Routes>
      <Route path="/" element={<TopNewsNetwork />} />
      <Route path="/denizen" element={<DenizenSection />} />
      <Route path="/degen" element={<DegenSection />} />
      <Route path="/angel" element={<Navigate to="/denizen" replace />} />
      <Route path="/demon" element={<Navigate to="/degen" replace />} />

      {LEGACY_CATEGORY_REDIRECTS.map(({ from, to }) => (
        <Route key={from} path={from} element={<Navigate to={to} replace />} />
      ))}

      <Route path="/profile" element={<CryptoProfile />} />
      <Route path="/crypto-profile-jobs" element={<CryptoProfileJobs />} />

      {CATEGORY_INSTANCES.map((inst) => (
        <Route
          key={`${inst.pathPrefix}-csel`}
          path={`${inst.pathPrefix}/comments/selected/:id`}
          element={<CryptoCommentSelected />}
        />
      ))}
      {CATEGORY_INSTANCES.map((inst) => (
        <Route
          key={`${inst.pathPrefix}-crep`}
          path={`${inst.pathPrefix}/comments/reply/:id`}
          element={<CryptoReplySelected />}
        />
      ))}

      {CATEGORY_INSTANCES.map((inst) => (
        <Route
          key={`${inst.pathPrefix}-item`}
          path={`${inst.pathPrefix}/item/:id`}
          element={
            inst.categoryKey === "AI" ? (
              <AINewsItem />
            ) : (
              <CryptoNewsItemShell categoryKey={inst.categoryKey} />
            )
          }
        />
      ))}
      {CATEGORY_INSTANCES.map((inst) => (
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

      {CATEGORY_INSTANCES.map((inst) => (
        <Route
          key={inst.pathPrefix}
          path={`${inst.pathPrefix}/*`}
          element={<CategoryInstancePage />}
        />
      ))}

      <Route path="*" element={<TopNewsNetwork />} />
    </Routes>
  );
}

export default App;
