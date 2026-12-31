(function () {
  var GA_ID = "G-XLSN4GZ9PP";
  var CLARITY_ID = "zu7svit9op";
  var SENSITIVE_ROUTE_RE =
    /^\/(profile|admin|humanity|a-rich-mans-news|messages|notifications|user-votes|user-comments|crypto-profile-jobs)(\/|$)/i;
  var STRIP_QUERY_PARAMS = ["code", "state", "stripe_session_id"];
  var gaConfigured = false;
  var clarityLoaded = false;

  function isSensitiveRoute(pathname) {
    return SENSITIVE_ROUTE_RE.test(pathname || "/");
  }

  function sanitizeLocationForGa(hrefStr) {
    try {
      var u = new URL(hrefStr || window.location.href, window.location.origin);
      for (var i = 0; i < STRIP_QUERY_PARAMS.length; i++) {
        u.searchParams.delete(STRIP_QUERY_PARAMS[i]);
      }
      return {
        page_location: u.toString(),
        page_path: u.pathname + u.search
      };
    } catch (_) {
      return {
        page_location: (window.location.origin || "") + (window.location.pathname || "/"),
        page_path: window.location.pathname || "/"
      };
    }
  }

  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;

  function loadClarityOnce() {
    if (clarityLoaded) return;
    clarityLoaded = true;
    (function (c, l, a, r, i, t, y) {
      c[a] =
        c[a] ||
        function () {
          (c[a].q = c[a].q || []).push(arguments);
        };
      t = l.createElement(r);
      t.async = 1;
      t.src = "https://www.clarity.ms/tag/" + i;
      y = l.getElementsByTagName(r)[0];
      if (y && y.parentNode) {
        y.parentNode.insertBefore(t, y);
      } else if (l.head) {
        l.head.appendChild(t);
      }
    })(window, document, "clarity", "script", CLARITY_ID);
  }

  function stopClaritySafe() {
    if (typeof window.clarity === "function") {
      try {
        window.clarity("consent", false);
      } catch (_) {}
      try {
        window.clarity("stop");
      } catch (_) {}
    }
  }

  function syncAnalyticsForPath(pathname) {
    var path = pathname || window.location.pathname || "/";
    if (isSensitiveRoute(path)) {
      window["ga-disable-" + GA_ID] = true;
      stopClaritySafe();
      return;
    }

    window["ga-disable-" + GA_ID] = false;
    var sanitized = sanitizeLocationForGa(window.location.href);
    if (!gaConfigured) {
      gaConfigured = true;
      gtag("js", new Date());
      gtag("config", GA_ID, {
        page_location: sanitized.page_location,
        page_path: sanitized.page_path
      });
    } else {
      gtag("set", {
        page_location: sanitized.page_location,
        page_path: sanitized.page_path
      });
    }

    if (!clarityLoaded) {
      loadClarityOnce();
    } else if (typeof window.clarity === "function") {
      try {
        window.clarity("consent", true);
      } catch (_) {}
    }
  }

  function installAnalyticsHistoryGuard() {
    if (typeof history === "undefined") return;
    ["pushState", "replaceState"].forEach(function (fnName) {
      var cur = history[fnName];
      if (typeof cur !== "function" || cur.__tnAnalyticsGuard) return;
      var wrapped = function () {
        var ret = cur.apply(this, arguments);
        syncAnalyticsForPath(window.location.pathname);
        return ret;
      };
      wrapped.__tnAnalyticsGuard = true;
      history[fnName] = wrapped;
    });
    if (!window.__tnAnalyticsPopstateInstalled) {
      window.__tnAnalyticsPopstateInstalled = true;
      window.addEventListener("popstate", function () {
        syncAnalyticsForPath(window.location.pathname);
      });
    }
  }

  window.__tnSyncAnalyticsRoute = syncAnalyticsForPath;
  installAnalyticsHistoryGuard();
  syncAnalyticsForPath(window.location.pathname);
})();
