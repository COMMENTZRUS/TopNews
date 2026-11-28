(function () {
  try {
    var p = (location.pathname || "/").replace(/\/+$/, "") || "/";
    var map = {
      "/crypto": "Crypto",
      "/ai": "AI",
      "/memecoins": "Memecoins",
      "/depin": "DePIN",
      "/podcasts": "DePIN",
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
      "/degen/dark-ai": "dark-ai",
      "/degen/robotics": "robotics",
      "/degen/cyberhacks": "cyberhacks",
      "/degen/psychedelia": "psychedelia",
      "/degen/gangsta-rap": "gangsta-rap",
      "/degen/politics": "politics",
      "/degen/sportsbetting": "sportsbetting",
      "/degen/degen": "degen"
    };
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
    var url =
      "/api/topnews/items/feed?mode=" +
      encodeURIComponent(mode) +
      "&cat=" +
      encodeURIComponent(cat) +
      "&page=0&limit=60";
    window.__tnPrefetchFeed = {
      key: key,
      promise: fetch(url, { credentials: "same-origin" })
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
  } catch (e) {}
})();
