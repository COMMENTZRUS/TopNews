import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { CommentHeader } from "../commentProtocol/CommentHeader";
import { ThreadTrustControls } from "../commentProtocol/ThreadTrustControls";
import { TopNewsMenuShell } from "../TopNewsMenuShell";
import { HnPageShell } from "../layout/HnPageShell";
import { displayItemEmoji } from "../../lib/submitEmojis";
import type { EarnedEmojiBadge, LegacyComment } from "../../lib/commentProtocol/constants";

vi.mock("../../pages/header", () => ({
  default: () => React.createElement("span", null, "Connect"),
}));

describe("Accessibility & Semantic HTML parity", () => {
  it("renders header, main, footer, nav, and h1 landmarks on TopNewsMenuShell (/)", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(TopNewsMenuShell, {
          variant: "main",
          hub: "main",
          logo: React.createElement("span", null, "TopNews"),
        }),
      ),
    );
    expect(html).toContain("<header>");
    expect(html).toContain("<main");
    expect(html).toContain("<footer");
    expect(html).toContain("<nav");
    expect(html).toContain("<h1");
  });

  it("renders header, nav, main, footer, and h1 landmarks on HnPageShell (/crypto, /pools)", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(HnPageShell, {
          navLeft: React.createElement("span", null, "Crypto"),
          pageHeading: "Crypto",
          footerMode: "compact",
          children: React.createElement("div", null, "Feed body"),
        }),
      ),
    );
    expect(html).toContain("<header>");
    expect(html).toContain("<nav");
    expect(html).toContain('<main id="main-content">');
    expect(html).toContain("<footer>");
    expect(html).toContain('<h1 class="tn-sr-only">Crypto</h1>');
  });

  it("renders Upvote as a button and avoids duplicate adjacent /user/<handle> links in CommentHeader", () => {
    const badges: EarnedEmojiBadge[] = [
      {
        id: "comments_1",
        emoji: "💬",
        name: "First Words",
        description: "Posted first comment",
        category: "comments",
        rarity: "common",
      },
      {
        id: "pool_earner",
        emoji: "🏅",
        name: "Pool Earner",
        description: "Earned USDC",
        category: "economy",
        rarity: "uncommon",
      },
    ];
    const comment: LegacyComment = {
      _id: "c_a11y_1",
      author: "alice",
      comment: "hello world",
      createdAt: new Date().toISOString(),
      points: 3,
      replies: [],
      item: "item_1",
      category: "Crypto",
      authorBadges: badges,
    };

    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(CommentHeader, {
          comment,
          isUpvoted: false,
          onVote: vi.fn(),
        }),
      ),
    );

    expect(html).toContain('<button type="button" aria-label="Upvote"');
    expect(html).not.toContain('alt="Upvote"');
    const userLinkMatches = html.match(/href="\/user\/alice"/g) ?? [];
    expect(userLinkMatches).toHaveLength(1);
  });

  it("renders an accessible filter select with all 4 modes and aria-pressed sort buttons", () => {
    const html = renderToStaticMarkup(
      React.createElement(ThreadTrustControls, {
        sort: "reputation",
        filter: "all",
        onSortChange: vi.fn(),
        onFilterChange: vi.fn(),
      }),
    );

    expect(html).toContain('<select aria-label="Filter comments"');
    expect(html).toContain("All comments");
    expect(html).toContain("Verified humans only");
    expect(html).toContain("High reputation only");
    expect(html).toContain("Staked claims only");
    expect(html).toContain('aria-pressed="true"');
  });

  it("pluralizes 1 point vs N points in CommentHeader and normalizes broken gendered ZWJ emojis", () => {
    const singlePointComment: LegacyComment = {
      _id: "c_pt_1",
      author: "bob",
      comment: "singular point",
      createdAt: new Date().toISOString(),
      points: 1,
      replies: [],
      item: "item_1",
      category: "Crypto",
    };
    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        null,
        React.createElement(CommentHeader, {
          comment: singlePointComment,
          isUpvoted: false,
          onVote: vi.fn(),
        }),
      ),
    );
    expect(html).toContain("1 point");
    expect(html).not.toContain("1 points");
    expect(displayItemEmoji("🏃‍♂️")).toBe("🏃");
  });
});
