(function () {
  var SENSITIVE_ROUTE_RE =
    /^\/(profile|admin|humanity|a-rich-mans-news|messages|notifications|user-votes|user-comments|crypto-profile-jobs)(\/|$)/i;
  var FTDP_RECORDS_URL_PREFIX = "https://ftdp-node-production.up.railway.app/v1/records";
  var OPT_OUT_STORAGE_KEY = "tn_ftdp_opt_out";
  var initialized = false;
  var postPopstateInstalled = false;
  var userOptedOut = false;
  var internalConsentUpdate = false;

  function isSensitiveRoute(pathname) {
    return SENSITIVE_ROUTE_RE.test(pathname || "/");
  }

  function hasPrivacySignal() {
    try {
      if (typeof navigator !== "undefined") {
        if (navigator.globalPrivacyControl === true) return true;
        if (navigator.doNotTrack === "1" || navigator.doNotTrack === "yes") return true;
      }
      if (typeof window !== "undefined" && window.doNotTrack === "1") return true;
    } catch (_) {}
    return false;
  }

  function hasPersistedOptOut() {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        var raw = window.localStorage.getItem(OPT_OUT_STORAGE_KEY);
        return raw === "1" || raw === "true";
      }
    } catch (_) {}
    return false;
  }

  function isOptedOut() {
    return userOptedOut || hasPrivacySignal() || hasPersistedOptOut();
  }

  function persistOptOut(optOut) {
    userOptedOut = Boolean(optOut);
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        if (userOptedOut) {
          window.localStorage.setItem(OPT_OUT_STORAGE_KEY, "1");
        } else {
          window.localStorage.removeItem(OPT_OUT_STORAGE_KEY);
        }
      }
    } catch (_) {}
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
        if (isFtdpRecordsUrl(reqUrl) && (isOptedOut() || isSensitiveRoute(window.location.pathname))) {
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

  function installSetConsentGuard() {
    if (!window.FTDP || typeof window.FTDP.setConsent !== "function") return;
    if (window.FTDP.setConsent.__tnFtdpConsentGuard) return;
    var origSetConsent = window.FTDP.setConsent;
    var wrappedSetConsent = function (flag) {
      var normalized = String(flag == null ? "0" : flag).trim();
      if (!internalConsentUpdate) {
        if (normalized === "0") {
          persistOptOut(true);
        } else if (hasPrivacySignal()) {
          normalized = "0";
        } else {
          persistOptOut(false);
        }
      }
      if (isOptedOut() && normalized !== "0") {
        normalized = "0";
      }
      return origSetConsent.call(this, normalized);
    };
    wrappedSetConsent.__tnFtdpConsentGuard = true;
    window.FTDP.setConsent = wrappedSetConsent;
  }

  function setConsentSafe(flag) {
    if (window.FTDP && typeof window.FTDP.setConsent === "function") {
      installSetConsentGuard();
      var effectiveFlag = isOptedOut() ? "0" : flag;
      internalConsentUpdate = true;
      try {
        window.FTDP.setConsent(effectiveFlag);
      } catch (_) {
      } finally {
        internalConsentUpdate = false;
      }
    }
  }

  function syncFtdpConsentForPath(pathname) {
    var path = pathname || window.location.pathname || "/";
    if (isOptedOut() || isSensitiveRoute(path)) {
      setConsentSafe("0");
      return;
    }
    if (!initialized) {
      initFtdp();
      return;
    }
    setConsentSafe("15");
  }

  function setFtdpOptOut(optOut) {
    persistOptOut(Boolean(optOut));
    if (isOptedOut()) {
      setConsentSafe("0");
    } else {
      syncFtdpConsentForPath(window.location.pathname);
    }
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
        if (isOptedOut() || enteringSensitive || leavingSensitive) {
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
      if (isOptedOut() || isSensitiveRoute(window.location.pathname)) {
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

  function installStorageOptOutListener() {
    if (window.__tnFtdpStorageListenerInstalled) return;
    window.__tnFtdpStorageListenerInstalled = true;
    window.addEventListener("storage", function (ev) {
      if (!ev || ev.key === null || ev.key === OPT_OUT_STORAGE_KEY) {
        if (isOptedOut()) {
          setConsentSafe("0");
        } else {
          syncFtdpConsentForPath(window.location.pathname);
        }
      }
    });
  }

  function initFtdp() {
    installFetchGuard();
    installSetConsentGuard();
    if (isOptedOut() || isSensitiveRoute(window.location.pathname)) {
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
          ecommerce: false
        },
        compliance: {
          plan: "free-community",
          policyVersion: "2026-04",
          jurisdiction: "AUTO",
          defaultListSlug: "default-contacts"
        }
      });
      installSetConsentGuard();
      installHistoryGuard();
      installPostPopstateGuard();
    }
  }

  installFetchGuard();
  installStorageOptOutListener();
  window.__tnSyncFtdpConsent = syncFtdpConsentForPath;
  window.__tnSetFtdpOptOut = setFtdpOptOut;
  window.__tnIsFtdpOptedOut = isOptedOut;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFtdp, { once: true });
  } else {
    initFtdp();
  }
  window.addEventListener("load", initFtdp, { once: true });
})();
