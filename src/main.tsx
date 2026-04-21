import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

import Providers from "./assets/providers/privyProvider";
import { BrowserRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { PopupProvider } from "./assets/providers/popupContext";
import { installApiFetchRewrite } from "./lib/apiBase";

installApiFetchRewrite();

type FallbackBoundaryProps = {
  children: ReactNode;
  fallback: ReactNode;
};

type FallbackBoundaryState = {
  hasError: boolean;
};

class FallbackBoundary extends Component<
  FallbackBoundaryProps,
  FallbackBoundaryState
> {
  state: FallbackBoundaryState = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    console.error("Provider initialization failed:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }

    return this.props.children;
  }
}

// Define the root component with providers
const Root = () => {
  const appTree = (
    <HelmetProvider>
      <BrowserRouter>
        <PopupProvider>
          <App />
        </PopupProvider>
      </BrowserRouter>
    </HelmetProvider>
  );

  return (
    <StrictMode>
      <FallbackBoundary fallback={appTree}>
        <Providers>{appTree}</Providers>
      </FallbackBoundary>
    </StrictMode>
  );
};

// Render the Root component into the `#root` div
const rootElement = document.getElementById("root");
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(<Root />);
}
