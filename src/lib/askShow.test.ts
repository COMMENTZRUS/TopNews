import { describe, expect, it } from "vitest";
import {
  formatSubmitTitleForType,
  hasAskPrefix,
  hasShowPrefix,
  isAskItem,
  isShowItem,
} from "./askShow";
import { CATEGORY_INSTANCES, matchCategoryInstance } from "./categoryInstances";
import {
  invalidateAllCachedFeeds,
  prependItemToCachedFeeds,
  readCachedFeed,
} from "./feedPrefetch";

describe("Ask & Show support across all 27 TopNews categories", () => {
  it("routes /ask, /show, and /submit cleanly for every category instance", () => {
    expect(CATEGORY_INSTANCES.length).toBe(27);
    for (const board of CATEGORY_INSTANCES) {
      expect(matchCategoryInstance(`${board.pathPrefix}/ask`)).toEqual({
        def: board,
        view: "ask",
      });
      expect(matchCategoryInstance(`${board.pathPrefix}/show`)).toEqual({
        def: board,
        view: "show",
      });
      expect(matchCategoryInstance(`${board.pathPrefix}/submit`)).toEqual({
        def: board,
        view: "submit",
      });
    }
  });

  it("recognizes board-specific, legacy (AskTT/ShowTT/AskCN/ShowCN), and universal prefixes for every board", () => {
    for (const board of CATEGORY_INSTANCES) {
      expect(hasAskPrefix(`Ask ${board.title}: Question?`, board.categoryKey)).toBe(true);
      expect(hasShowPrefix(`Show ${board.title}: My build`, board.categoryKey)).toBe(true);
      expect(hasAskPrefix("AskTT: BTC to $1M?", board.categoryKey)).toBe(true);
      expect(hasShowPrefix("showTT: toptop in JS", board.categoryKey)).toBe(true);
      expect(hasAskPrefix("Ask: General question", board.categoryKey)).toBe(true);
      expect(hasShowPrefix("Show: My app", board.categoryKey)).toBe(true);
      expect(hasAskPrefix("AskCN: Legacy", board.categoryKey)).toBe(true);
      expect(hasShowPrefix("ShowAIN: Legacy AI", board.categoryKey)).toBe(true);
    }
  });

  it("treats text-only self-posts as Ask unless prefixed with Show", () => {
    expect(
      isAskItem({ title: "What wallet do you use?", url: "", text: "Looking for recs" }, "Crypto"),
    ).toBe(true);
    expect(
      isAskItem(
        { title: "Show Robotics: Open-source arm", url: "", text: "Built this over the weekend" },
        "robotics",
      ),
    ).toBe(false);
    expect(
      isShowItem({ title: "Show Robotics: Open-source arm" }, "robotics"),
    ).toBe(true);
  });

  it("formats submit titles without double-prefixing", () => {
    expect(formatSubmitTitleForType("Best books?", "ask", "Books", "good-books")).toBe(
      "Ask Books: Best books?",
    );
    expect(formatSubmitTitleForType("Ask Books: Best books?", "ask", "Books", "good-books")).toBe(
      "Ask Books: Best books?",
    );
    expect(formatSubmitTitleForType("AskTT: Best books?", "ask", "Books", "good-books")).toBe(
      "AskTT: Best books?",
    );
    expect(formatSubmitTitleForType("My rover", "show", "Robotics", "robotics")).toBe(
      "Show Robotics: My rover",
    );
    expect(formatSubmitTitleForType("Show Robotics: My rover", "show", "Robotics", "robotics")).toBe(
      "Show Robotics: My rover",
    );
    expect(formatSubmitTitleForType("Regular link", "story", "Crypto", "Crypto")).toBe(
      "Regular link",
    );
  });

  it("optimistically prepends Ask and Show submissions into their respective cached feeds", () => {
    invalidateAllCachedFeeds();
    prependItemToCachedFeeds("robotics", {
      _id: "ask_1",
      title: "Ask Robotics: Best lidar under $200?",
      text: "Building an indoor rover.",
      points: 1,
      author: "alice",
      createdAt: new Date().toISOString(),
    });
    expect(readCachedFeed("ask", "robotics", 0)?.items[0]?._id).toBe("ask_1");
    expect(readCachedFeed("show", "robotics", 0)).toBeUndefined();

    prependItemToCachedFeeds("open-source-ai", {
      _id: "show_1",
      title: "Show Open Source AI: Tiny local reranker",
      url: "https://example.com/reranker",
      points: 1,
      author: "bob",
      createdAt: new Date().toISOString(),
    });
    expect(readCachedFeed("show", "open-source-ai", 0)?.items[0]?._id).toBe("show_1");
    expect(readCachedFeed("ask", "open-source-ai", 0)).toBeUndefined();
    invalidateAllCachedFeeds();
  });
});
