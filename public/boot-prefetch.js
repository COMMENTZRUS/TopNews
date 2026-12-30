(function () {
  try {
    var p = (location.pathname || "/").replace(/\/+$/, "") || "/";
    var map = {
      "/crypto": "Crypto",
      "/ai": "AI",
      "/memecoins": "Memecoins",
      "/podcasts": "Podcasts",
      "/depin": "Podcasts",
      "/nft": "NFT",
      "/desci": "DeSci",
      "/film": "Film",
      "/gaming": "Gaming",
      "/awesome-news": "awesome-news",
      "/brutal-news": "brutal-news",
      "/denizen/good-books": "good-books",
      "/denizen/open-source-ai": "open-source-ai",
      "/denizen/cool-hardware": "cool-hardware",
      "/denizen/nature": "nature",
      "/denizen/health-and-fitness": "health-and-fitness",
      "/denizen/longevity": "health-and-fitness",
      "/denizen/ai-agriculture": "ai-agriculture",
      "/denizen/online-courses": "online-courses",
      "/denizen/travel-destinations": "travel-destinations",
      "/denizen/ai-hollywood": "travel-destinations",
      "/degen/dark-ai": "dark-ai",
      "/degen/robotics": "robotics",
      "/degen/cyberhacks": "cyberhacks",
      "/degen/psychedelia": "psychedelia",
      "/degen/gangsta-rap": "gangsta-rap",
      "/degen/politics": "politics",
      "/degen/sportsbetting": "sportsbetting",
      "/degen/degen": "degen"
    };
    var isLocal =
      location.hostname === "localhost" || location.hostname === "127.0.0.1";
    var defaultApiOrigin = "https://topnews-api-production.up.railway.app";
    var resolvedApiOrigin = defaultApiOrigin;
    try {
      var metaEl =
        typeof document !== "undefined" &&
        document.querySelector &&
        document.querySelector('meta[name="tn-api-origin"]');
      var metaRaw = metaEl && metaEl.getAttribute ? String(metaEl.getAttribute("content") || "").trim() : "";
      if (metaRaw) {
        var parsedMeta = new URL(metaRaw);
        if (parsedMeta.protocol === "https:" && !parsedMeta.username && !parsedMeta.password) {
          resolvedApiOrigin = parsedMeta.origin.replace(/\/+$/, "");
        }
      }
    } catch (e) {}

    // Direct public story permalink prefetch (starts GET /items/:id before JS finishes parsing).
    var itemMatch = p.match(/^(.+)\/item\/([^/]+)$/);
    if (itemMatch && map[itemMatch[1]] && itemMatch[1] !== "/a-rich-mans-news") {
      var rawItemId = "";
      try {
        rawItemId = decodeURIComponent(itemMatch[2]).trim();
      } catch (e) {
        rawItemId = itemMatch[2].trim();
      }
      if (rawItemId && /^[a-zA-Z0-9_-]{1,128}$/.test(rawItemId)) {
        var itemUrl =
          (isLocal ? "/api/topnews" : resolvedApiOrigin) +
          "/items/" +
          encodeURIComponent(rawItemId);
        window.__tnPrefetchItem = {
          id: rawItemId,
          promise: fetch(itemUrl, {
            credentials: isLocal ? "same-origin" : "omit",
            cache: "default"
          })
            .then(function (r) {
              return r.ok ? r.json() : null;
            })
            .catch(function () {
              return null;
            })
        };

        // Also prefetch the Comment Protocol L1 thread in parallel at t=0ms (unless user set a custom indexer).
        var hasCustomIndexer = false;
        try {
          hasCustomIndexer = Boolean(window.localStorage.getItem("tn_custom_indexer_origin"));
        } catch (e) {}
        if (
          !isLocal &&
          !hasCustomIndexer &&
          typeof crypto !== "undefined" &&
          crypto.subtle &&
          typeof crypto.subtle.digest === "function" &&
          typeof TextEncoder !== "undefined"
        ) {
          var targetInput =
            "url:https://topnews.network" +
            itemMatch[1].toLowerCase() +
            "/item/" +
            encodeURIComponent(rawItemId);
          var encoded = new TextEncoder().encode(targetInput);
          window.__tnPrefetchThread = {
            targetKey: itemMatch[1] + ":" + rawItemId,
            promise: crypto.subtle
              .digest("SHA-256", encoded)
              .then(function (buf) {
                var bytes = new Uint8Array(buf);
                var hex = "";
                for (var i = 0; i < bytes.length; i++) {
                  hex += bytes[i].toString(16).padStart(2, "0");
                }
                return fetch(
                  "https://www.commentprotocol.com/api/v1/thread/" +
                    hex +
                    "?appId=topnews&sort=reputation&filter=all",
                  { method: "GET", cache: "default" }
                )
                  .then(function (r) {
                    return r.ok ? r.json() : null;
                  })
                  .then(function (data) {
                    return data && Array.isArray(data.comments)
                      ? { hash: hex, comments: data.comments }
                      : null;
                  });
              })
              .catch(function () {
                return null;
              })
          };
        }
      }
      return;
    }

    // Direct public category comments feed prefetch (starts GET /comments/recent at t=0ms).
    var commentsMatch = p.match(/^(.+)\/comments$/);
    if (commentsMatch && map[commentsMatch[1]] && commentsMatch[1] !== "/a-rich-mans-news") {
      var commentsCat = map[commentsMatch[1]];
      var hasCustomIdx = false;
      try {
        hasCustomIdx = Boolean(window.localStorage.getItem("tn_custom_indexer_origin"));
      } catch (e) {}
      if (!isLocal && !hasCustomIdx) {
        var recentUrl =
          "https://www.commentprotocol.com/api/v1/apps/topnews/comments/recent?appId=topnews&category=" +
          encodeURIComponent(commentsCat) +
          "&page=1&limit=30";
        window.__tnPrefetchRecentComments = {
          category: commentsCat,
          page: 0,
          promise: fetch(recentUrl, { method: "GET", cache: "default" })
            .then(function (r) {
              return r.ok ? r.json() : null;
            })
            .then(function (data) {
              return data && Array.isArray(data.comments) ? data.comments : null;
            })
            .catch(function () {
              return null;
            })
        };
      }
      if (!isLocal) {
        var commentsPoolUrl =
          "/api/edge-pool?cat=" +
          encodeURIComponent(commentsCat) +
          "&unified=1&label=" +
          encodeURIComponent(commentsCat);
        window.__tnPrefetchPool = {
          key: commentsCat,
          unified: true,
          promise: fetch(commentsPoolUrl, { credentials: "same-origin" })
            .then(function (r) {
              return r.ok ? r.json() : null;
            })
            .catch(function () {
              return null;
            })
        };
      }
      return;
    }

    // Direct /top ("Top Today") prefetch at t=0ms.
    if (p === "/top") {
      var topUrl =
        (isLocal ? "/api/topnews" : resolvedApiOrigin) + "/items/top-today?limit=60";
      window.__tnPrefetchTopToday = {
        promise: fetch(topUrl, {
          credentials: isLocal ? "same-origin" : "omit",
          cache: "default"
        })
          .then(function (r) {
            return r.ok ? r.json() : null;
          })
          .then(function (d) {
            return Array.isArray(d) ? d : null;
          })
          .catch(function () {
            return null;
          })
      };
      return;
    }

    // Direct /search?q=... prefetch at t=0ms.
    if (p === "/search") {
      var sp = new URLSearchParams(location.search || "");
      var sq = (sp.get("q") || "").trim();
      if (sq.length >= 2) {
        var searchUrl =
          (isLocal ? "/api/topnews" : resolvedApiOrigin) +
          "/items/search?q=" +
          encodeURIComponent(sq) +
          "&limit=50";
        window.__tnPrefetchSearch = {
          q: sq,
          promise: fetch(searchUrl, {
            credentials: isLocal ? "same-origin" : "omit",
            cache: "default"
          })
            .then(function (r) {
              return r.ok ? r.json() : null;
            })
            .then(function (d) {
              return Array.isArray(d) ? d : null;
            })
            .catch(function () {
              return null;
            })
        };
      }
      return;
    }

    var mode = "main";
    var cat = map[p];
    if (!cat) {
      var m = p.match(/^(.+)\/(new|ask|show)$/);
      if (m && map[m[1]]) {
        cat = map[m[1]];
        mode = m[2] === "new" ? "newest" : m[2];
      }
    }
    if (!cat) return;
    var key = mode + ":" + cat + ":0";
    var dirtyUntil = 0;
    try {
      dirtyUntil = Number(window.sessionStorage.getItem("tn_feed_dirty_until") || 0);
    } catch (e) {}
    var isDirty = dirtyUntil > Date.now();
    // Hit TopNews-API directly (always warm ~250-300ms) instead of cold-starting Vercel /api/edge-feed (~1.8s).
    var feedOrigin = isLocal
      ? "/api/topnews/items/feed?mode="
      : resolvedApiOrigin + "/items/feed?mode=";
    var feedUrl =
      feedOrigin +
      encodeURIComponent(mode) +
      "&cat=" +
      encodeURIComponent(cat) +
      "&page=0&limit=60" +
      (isDirty ? "&fresh=1" : "");
    window.__tnPrefetchFeed = {
      key: key,
      fresh: isDirty,
      promise: fetch(feedUrl, {
        credentials: isLocal ? "same-origin" : "omit",
        cache: isDirty ? "no-store" : "default"
      })
        .then(function (r) {
          return r.ok && r.headers.get("x-feed-counts-complete") !== "0"
            ? r.json()
            : null;
        })
        .then(function (d) {
          return Array.isArray(d) ? d : null;
        })
        .catch(function () {
          return null;
        })
    };

    // Prefetch unified edge prize pool in parallel with the board feed on production.
    if (!isLocal) {
      var poolUrl =
        "/api/edge-pool?cat=" +
        encodeURIComponent(cat) +
        "&unified=1&label=" +
        encodeURIComponent(cat);
      window.__tnPrefetchPool = {
        key: cat,
        unified: true,
        promise: fetch(poolUrl, { credentials: "same-origin" })
          .then(function (r) {
            return r.ok ? r.json() : null;
          })
          .catch(function () {
            return null;
          })
      };
    }
  } catch (e) {}
})();
