(function () {
  var SENSITIVE_ROUTE_RE =
    /^\/(profile|admin|humanity|a-rich-mans-news|messages|notifications|user-votes|crypto-profile-jobs)(\/|$)/i;
  var FTDP_RECORDS_URL_PREFIX = "https://ftdp-node-production.up.railway.app/v1/records";
  var initialized = false;
  var postPopstateInstalled = false;

  function isSensitiveRoute(pathname) {
    return SENSITIVE_ROUTE_RE.test(pathname || "/");
  }

  function extractRequestUrl(input) {
    if (typeof input === "string") return input;
    if (input && typeof input === "object") {
      if (typeof input.url === "string") return input.url;
      if (typeof input.href === "string") return input.href;
    }
    return "";
  }

  function isFtdpRecordsUrl(url) {
    if (!url) return false;
    var clean = String(url).split(/[?#]/)[0];
    return clean === FTDP_RECORDS_URL_PREFIX || clean.indexOf(FTDP_RECORDS_URL_PREFIX + "/") === 0;
  }

  function installFetchGuard() {
    if (typeof window === "undefined" || typeof window.fetch !== "function") return;
    if (window.fetch.__tnFtdpFetchGuard) return;
    var origFetch = window.fetch;
    var wrappedFetch = function (input, init) {
      try {
        var reqUrl = extractRequestUrl(input);
        if (isFtdpRecordsUrl(reqUrl) && isSensitiveRoute(window.location.pathname)) {
          return Promise.resolve(
            typeof Response === "function"
              ? new Response(null, { status: 204, statusText: "No Content" })
              : { ok: true, status: 204, json: function () { return Promise.resolve({}); }, text: function () { return Promise.resolve(""); } }
          );
        }
      } catch (_) {}
      return origFetch.apply(this, arguments);
    };
    wrappedFetch.__tnFtdpFetchGuard = true;
    window.fetch = wrappedFetch;
  }

  function resolvePathname(urlArg) {
    if (urlArg === undefined || urlArg === null || urlArg === "") {
      return window.location.pathname || "/";
    }
    try {
      return new URL(String(urlArg), window.location.href).pathname || "/";
    } catch (_) {
      return String(urlArg).split(/[?#]/)[0] || "/";
    }
  }

  function setConsentSafe(flag) {
    if (window.FTDP && typeof window.FTDP.setConsent === "function") {
      try {
        window.FTDP.setConsent(flag);
      } catch (_) {}
    }
  }

  function syncFtdpConsentForPath(pathname) {
    var path = pathname || window.location.pathname || "/";
    if (isSensitiveRoute(path)) {
      setConsentSafe("0");
      return;
    }
    if (!initialized) {
      initFtdp();
      return;
    }
    setConsentSafe("15");
  }

  function installHistoryGuard() {
    if (typeof history === "undefined") return;
    ["pushState", "replaceState"].forEach(function (fnName) {
      var cur = history[fnName];
      if (typeof cur !== "function" || cur.__tnFtdpGuard) return;
      var wrapped = function () {
        var nextPath = resolvePathname(arguments.length >= 3 ? arguments[2] : undefined);
        var leavingSensitive = isSensitiveRoute(window.location.pathname);
        var enteringSensitive = isSensitiveRoute(nextPath);
        if (enteringSensitive || leavingSensitive) {
          setConsentSafe("0");
        }
        var ret = cur.apply(this, arguments);
        syncFtdpConsentForPath(window.location.pathname);
        return ret;
      };
      wrapped.__tnFtdpGuard = true;
      history[fnName] = wrapped;
    });
  }

  function installPrePopstateGuard() {
    if (window.__tnFtdpPrePopstateInstalled) return;
    window.__tnFtdpPrePopstateInstalled = true;
    // Runs BEFORE FTDP's own popstate listener (registered inside FTDP.init) so Back/Forward
    // into a sensitive route disables consent before handleSpaRouteChange fires.
    window.addEventListener("popstate", function () {
      if (isSensitiveRoute(window.location.pathname)) {
        setConsentSafe("0");
      }
    });
  }

  function installPostPopstateGuard() {
    if (postPopstateInstalled) return;
    postPopstateInstalled = true;
    // Runs AFTER FTDP's own popstate listener so leaving a sensitive route keeps consent "0"
    // during FTDP's route-exit flush and only restores "15" once on a non-sensitive route.
    window.addEventListener("popstate", function () {
      syncFtdpConsentForPath(window.location.pathname);
    });
  }

  function initFtdp() {
    installFetchGuard();
    if (isSensitiveRoute(window.location.pathname)) {
      setConsentSafe("0");
      return;
    }
    if (initialized) {
      setConsentSafe("15");
      return;
    }
    if (window.FTDP && typeof window.FTDP.init === "function") {
      installPrePopstateGuard();
      initialized = true;
      window.FTDP.init({
        endpoint: "https://ftdp-node-production.up.railway.app",
        deploymentId: "0xaaeacf84f85627f6c94760b41d5592e0917a866f3c293997c1459eb17365fbe4",
        namespace: "topnews.network",
        consentFlags: "15",
        cookieBridge: false,
        payoutRail: "solana-usdc",
        contributorSolanaWallet: "dga7yi2pqYoMghGa21GrikdGiHNXZirx9gKSHfGRFmr",
        autoCapture: {
          pageViews: true,
          clicks: true,
          scrollDepth: true,
          forms: false,
          cookies: false,
          ecommerce: true
        },
        compliance: {
          plan: "free-community",
          policyVersion: "2026-04",
          jurisdiction: "AUTO",
          defaultListSlug: "default-contacts"
        }
      });
      installHistoryGuard();
      installPostPopstateGuard();
    }
  }

  installFetchGuard();
  window.__tnSyncFtdpConsent = syncFtdpConsentForPath;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFtdp, { once: true });
  } else {
    initFtdp();
  }
  window.addEventListener("load", initFtdp, { once: true });
})();
