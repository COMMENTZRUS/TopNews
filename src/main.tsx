import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import "../public/news.css";
import App from "./App";

import Providers from "./assets/providers/privyProvider";
import { BrowserRouter } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { PopupProvider } from "./assets/providers/popupContext";
import { installApiFetchRewrite } from "./lib/apiBase";

installApiFetchRewrite();

const Root = () => {
  return (
    <StrictMode>
      <Providers>
        <HelmetProvider>
          <BrowserRouter>
            <PopupProvider>
              <App />
            </PopupProvider>
          </BrowserRouter>
        </HelmetProvider>
      </Providers>
    </StrictMode>
  );
};

const rootElement = document.getElementById("root");
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(<Root />);
}
