import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import ReactDOM from "react-dom/client";
import "../public/news.css";
import App from "./App";

import { AuthBridgeProvider } from "./assets/providers/authBridge";
import { BrowserRouter } from "react-router-dom";
import { PopupProvider } from "./assets/providers/popupContext";
import { installApiFetchRewrite } from "./lib/apiBase";

installApiFetchRewrite();

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("TopNews render error:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            maxWidth: "520px",
            margin: "48px auto",
            padding: "20px",
            fontFamily: "Verdana, Geneva, sans-serif",
            fontSize: "12px",
            backgroundColor: "#f6f6ef",
            border: "1px solid #d5d5ca",
            borderRadius: "4px",
            color: "#222",
          }}
        >
          <div style={{ fontWeight: 700, fontSize: "14px", marginBottom: "8px", color: "#b00020" }}>
            TopNews hit an unexpected display error
          </div>
          <div style={{ marginBottom: "12px", wordBreak: "break-word", color: "#444" }}>
            {this.state.error.message || "Unknown client error"}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              backgroundColor: "#053eff",
              color: "#fff",
              border: "none",
              borderRadius: "3px",
              padding: "7px 14px",
              fontSize: "12px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Reload TopNews
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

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
      <AppErrorBoundary>
        <AuthBridgeProvider>
          <BrowserRouter>
            <PopupProvider>
              <App />
            </PopupProvider>
          </BrowserRouter>
        </AuthBridgeProvider>
      </AppErrorBoundary>
    </StrictMode>
  );
};

const rootElement = document.getElementById("root");
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(<Root />);
}
