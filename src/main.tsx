import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import "../public/news.css";
import App from "./App";

import { AuthBridgeProvider } from "./assets/providers/authBridge";
import { BrowserRouter } from "react-router-dom";
import { PopupProvider } from "./assets/providers/popupContext";
import { installApiFetchRewrite } from "./lib/apiBase";

installApiFetchRewrite();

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
