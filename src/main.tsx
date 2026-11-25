import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import "../public/news.css";
import App from "./App";

import { AuthBridgeProvider } from "./assets/providers/authBridge";
import { BrowserRouter } from "react-router-dom";
import { PopupProvider } from "./assets/providers/popupContext";
import { installApiFetchRewrite } from "./lib/apiBase";

installApiFetchRewrite();

// Auto-recover once if an open tab navigates to a lazy route chunk replaced by a newer deploy.
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    const key = "tn_preload_reload_at";
    const last = Number(sessionStorage.getItem(key) || "0");
    if (Date.now() - last > 15_000) {
      event.preventDefault();
      sessionStorage.setItem(key, String(Date.now()));
      window.location.reload();
    }
  });
}

const Root = () => {
  return (
    <StrictMode>
      <AuthBridgeProvider>
        <BrowserRouter>
          <PopupProvider>
            <App />
          </PopupProvider>
        </BrowserRouter>
      </AuthBridgeProvider>
    </StrictMode>
  );
};

const rootElement = document.getElementById("root");
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(<Root />);
}
