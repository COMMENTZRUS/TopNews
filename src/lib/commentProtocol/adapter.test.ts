// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  protocolNodeToLegacyComment,
  type ProtocolCommentNode,
} from "./constants";
import { enrichCommentsWithAuthors } from "./adapter";

function makeNode(overrides: Partial<ProtocolCommentNode> = {}): ProtocolCommentNode {
  return {
    id: "proto_cross_1",
    authorWallet: "So11111111111111111111111111111111111111112",
    authorOwnerWallet: "So11111111111111111111111111111111111111112",
    authorUsername: "cross_commenter",
    parentId: null,
    body: "Hello from Comment Protocol L1!",
    cid: "bafycross1",
    score: 5,
    upvotes: 5,
    downvotes: 0,
    commitmentStatus: "pending",
    createdAt: "2026-12-24T12:00:00.000Z",
    replies: [],
    ...overrides,
  };
}

describe("commentProtocol cross-site badges, streaks & PoH sync", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("preserves L1 authorBadges, streakDays, PoH flags, and reputationUsdc in protocolNodeToLegacyComment", () => {
    const childNode = makeNode({
      id: "proto_cross_reply",
      parentId: "proto_cross_1",
      authorUsername: "reply_human",
      authorHumanityVerified: false,
      authorGitcoinVerified: true,
      authorOg69Verified: false,
      authorStreakDays: 4,
      authorBadges: [
        {
          id: "gitcoin_passport",
          emoji: "🪪",
          name: "Gitcoin Passport",
          description: "Verified via Gitcoin",
          category: "identity",
          rarity: "rare",
        },
      ],
    });

    const rootNode = makeNode({
      authorHumanityVerified: true,
      authorGitcoinVerified: true,
      authorOg69Verified: true,
      authorStreakDays: 12,
      authorReputationUsdc: 45,
      authorBadges: [
        {
          id: "verified_human",
          emoji: "🖐️",
          name: "Humanity Verified",
          description: "Hand scan verified",
          category: "identity",
          rarity: "rare",
        },
        {
          id: "streak_7",
          emoji: "🔥",
          name: "7-Day Streak",
          description: "7 consecutive days",
          category: "community",
          rarity: "rare",
        },
      ],
      replies: [childNode],
    });

    const mapped = protocolNodeToLegacyComment(rootNode, "Crypto", "item-1");
    expect(mapped.humanityVerified).toBe(true);
    expect(mapped.gitcoinVerified).toBe(true);
    expect(mapped.og69Verified).toBe(true);
    expect(mapped.streakDays).toBe(12);
    expect(mapped.reputationUsdc).toBe(45);
    expect(mapped.authorBadges?.map((b) => b.id)).toEqual(["verified_human", "streak_7"]);

    expect(mapped.replyNodes?.[0].gitcoinVerified).toBe(true);
    expect(mapped.replyNodes?.[0].humanityVerified).toBe(false);
    expect(mapped.replyNodes?.[0].streakDays).toBe(4);
    expect(mapped.replyNodes?.[0].authorBadges?.map((b) => b.id)).toEqual(["gitcoin_passport"]);
  });

  it("preserves L1 badges, streak, and PoH flags when TopNews-API has no record for a cross-site commenter", async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ) as typeof fetch;

    const mapped = protocolNodeToLegacyComment(
      makeNode({
        authorUsername: "embed_visitor",
        authorHumanityVerified: true,
        authorGitcoinVerified: true,
        authorOg69Verified: false,
        authorStreakDays: 9,
        authorReputationUsdc: 25,
        authorBadges: [
          {
            id: "verified_human",
            emoji: "🖐️",
            name: "Humanity Verified",
            description: "Hand scan verified on L1",
          },
          {
            id: "gitcoin_passport",
            emoji: "🪪",
            name: "Gitcoin Passport",
            description: "Score 20+ on L1",
          },
        ],
      }),
      "Crypto",
      "item-2",
    );

    const [enriched] = await enrichCommentsWithAuthors([mapped], true);
    expect(enriched.humanityVerified).toBe(true);
    expect(enriched.gitcoinVerified).toBe(true);
    expect(enriched.og69Verified).toBe(false);
    expect(enriched.streakDays).toBe(9);
    expect(enriched.reputationUsdc).toBe(25);
    expect(enriched.authorBadges?.map((b) => b.id)).toEqual([
      "verified_human",
      "gitcoin_passport",
    ]);
  });

  it("merges TopNews-API and L1 badges, streak, and PoH flags without duplicates when both have data", async () => {
    const ownerWallet = "So11111111111111111111111111111111111111112";
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          [ownerWallet]: {
            username: "dual_user",
            reputationUsdc: 120,
            og69Verified: true,
            humanityVerified: true,
            gitcoinVerified: false,
            streakDays: 5,
            badges: [
              {
                id: "verified_human",
                emoji: "🖐️",
                name: "Humanity Verified (TopNews)",
                description: "Local TopNews entry preferred",
              },
              {
                id: "og69_holder",
                emoji: "👑",
                name: "OG69 Holder",
                description: "Verified NFT holder",
              },
            ],
          },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    ) as typeof fetch;

    const reply = makeNode({
      id: "proto_reply_merge",
      parentId: "proto_root_merge",
      authorWallet: ownerWallet,
      authorOwnerWallet: ownerWallet,
      authorUsername: "dual_user",
      authorGitcoinVerified: true,
      authorStreakDays: 11,
      authorBadges: [
        {
          id: "gitcoin_passport",
          emoji: "🪪",
          name: "Gitcoin Passport",
          description: "Verified on L1",
        },
      ],
    });

    const root = makeNode({
      id: "proto_root_merge",
      authorWallet: ownerWallet,
      authorOwnerWallet: ownerWallet,
      authorUsername: "dual_user",
      authorHumanityVerified: false,
      authorGitcoinVerified: true,
      authorOg69Verified: false,
      authorStreakDays: 14,
      authorReputationUsdc: 30,
      authorBadges: [
        {
          id: "humanity_verified",
          emoji: "🖐️",
          name: "Humanity Verified (L1 alias)",
          description: "Should deduplicate against verified_human",
        },
        {
          id: "og69_holder",
          emoji: "👑",
          name: "OG69 Holder (L1 dup)",
          description: "Should deduplicate against TopNews entry",
        },
        {
          id: "gitcoin_passport",
          emoji: "🪪",
          name: "Gitcoin Passport",
          description: "Extra L1 badge should be appended",
        },
      ],
      replies: [reply],
    });

    const mapped = protocolNodeToLegacyComment(root, "Crypto", "item-3");
    const [enriched] = await enrichCommentsWithAuthors([mapped], true);

    expect(enriched.reputationUsdc).toBe(120);
    expect(enriched.og69Verified).toBe(true);
    expect(enriched.humanityVerified).toBe(true);
    expect(enriched.gitcoinVerified).toBe(true);
    expect(enriched.streakDays).toBe(14);
    expect(enriched.authorBadges).toEqual([
      {
        id: "verified_human",
        emoji: "🖐️",
        name: "Humanity Verified (TopNews)",
        description: "Local TopNews entry preferred",
      },
      {
        id: "og69_holder",
        emoji: "👑",
        name: "OG69 Holder",
        description: "Verified NFT holder",
      },
      {
        id: "gitcoin_passport",
        emoji: "🪪",
        name: "Gitcoin Passport",
        description: "Extra L1 badge should be appended",
      },
    ]);

    // Verify nested reply also merges cleanly
    const enrichedReply = enriched.replyNodes?.[0];
    expect(enrichedReply?.humanityVerified).toBe(true);
    expect(enrichedReply?.gitcoinVerified).toBe(true);
    expect(enrichedReply?.og69Verified).toBe(true);
    expect(enrichedReply?.streakDays).toBe(11);
    expect(enrichedReply?.authorBadges?.map((b) => b.id)).toEqual([
      "verified_human",
      "og69_holder",
      "gitcoin_passport",
    ]);
  });
});
