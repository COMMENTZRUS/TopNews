(function () {
  var SENSITIVE_ROUTE_RE = /^\/(profile|admin|humanity|a-rich-mans-news)(\/|$)/i;
  var initialized = false;
  function isSensitiveRoute(pathname) {
    return SENSITIVE_ROUTE_RE.test(pathname || "/");
  }
  function initFtdp() {
    if (initialized || isSensitiveRoute(window.location.pathname)) return;
    if (window.FTDP && typeof window.FTDP.init === "function") {
      initialized = true;
      window.FTDP.init({
        endpoint: "https://ftdp-node-production.up.railway.app",
        deploymentId: "0xaaeacf84f85627f6c94760b41d5592e0917a866f3c293997c1459eb17365fbe4",
        namespace: "topnews.network",
        consentFlags: "11", // Anonymous browsing & privacy-safe ad cohorts (zero PII)
        payoutRail: "solana-usdc",
        contributorSolanaWallet: "dga7yi2pqYoMghGa21GrikdGiHNXZirx9gKSHfGRFmr",
        autoCapture: {
          pageViews: true,
          clicks: true,
          scrollDepth: true,
          forms: false,
          cookies: false
        }
      });
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFtdp, { once: true });
  } else {
    initFtdp();
  }
  window.addEventListener("load", initFtdp, { once: true });
})();
