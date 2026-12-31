import { describe, expect, it } from "vitest";
import { mergeGlobalLeaderboards, type GlobalLeaderboardPayload } from "./l1Money";

describe("mergeGlobalLeaderboards (M-9 L1 + Legacy leaderboard merge)", () => {
  const legacy: GlobalLeaderboardPayload = {
    byReputation: [
      {
        username: "alice",
        reputationUsdc: 25,
        karma: 100,
        totalTipsEarnedUsdc: 5,
        og69Verified: false,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        username: "whale",
        reputationUsdc: 100_050,
        karma: 20,
        totalTipsEarnedUsdc: 0,
        og69Verified: true,
        createdAt: "2026-01-02T00:00:00.000Z",
      },
    ],
    byKarma: [
      {
        username: "alice",
        reputationUsdc: 25,
        karma: 100,
        totalTipsEarnedUsdc: 5,
        og69Verified: false,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    byTipsEarned: [
      {
        username: "alice",
        reputationUsdc: 25,
        karma: 100,
        totalTipsEarnedUsdc: 5,
        og69Verified: false,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  };

  it("gracefully falls back to legacy payload when L1 returns null or empty", () => {
    expect(mergeGlobalLeaderboards(legacy, null)).toEqual(legacy);
    expect(mergeGlobalLeaderboards(legacy, { leaderboard: [] })).toEqual(legacy);
  });

  it("merges L1 reputation & tip totals, adds L1-only users, and prevents OG69 double-counting", () => {
    const l1Raw = {
      leaderboard: [
        {
          username: "alice",
          reputationMicroUsdc: "50000000", // $50 L1 rep -> $75 total
          totalTipsEarnedMicroUsdc: "12500000", // $12.50 L1 tips -> $17.50 total
          karma: 120,
        },
        {
          username: "bob",
          reputationMicroUsdc: "200000000", // $200 L1-only rep
          totalTipsEarnedMicroUsdc: "40000000", // $40 L1-only tips
          karma: 50,
        },
        {
          username: "whale",
          reputationMicroUsdc: "100025000000", // $100,025 (includes OG69 bonus) -> should merge to $100,075, not $200,075
          og69Verified: true,
        },
      ],
    };

    const merged = mergeGlobalLeaderboards(legacy, l1Raw);

    expect(merged.byReputation.map((r) => [r.username, r.reputationUsdc])).toEqual([
      ["whale", 100_075],
      ["bob", 200],
      ["alice", 75],
    ]);

    expect(merged.byTipsEarned.map((r) => [r.username, r.totalTipsEarnedUsdc])).toEqual([
      ["bob", 40],
      ["alice", 17.5],
    ]);

    expect(merged.byKarma[0]).toMatchObject({ username: "alice", karma: 120 });
  });

  it("M-16: returns empty byTipsEarned when no users have earned tips (no $0.00 fallback)", () => {
    const noTipsLegacy: GlobalLeaderboardPayload = {
      byReputation: [
        {
          username: "whale",
          reputationUsdc: 100_000,
          karma: 50,
          totalTipsEarnedUsdc: 0,
          og69Verified: true,
          createdAt: "2026-01-02T00:00:00.000Z",
        },
      ],
      byKarma: [],
      byTipsEarned: [],
    };
    const l1Raw = {
      leaderboard: [
        {
          username: "bob",
          reputationMicroUsdc: "20000000",
          totalTipsEarnedMicroUsdc: "0",
          karma: 10,
        },
      ],
    };

    const merged = mergeGlobalLeaderboards(noTipsLegacy, l1Raw);
    expect(merged.byReputation.length).toBe(2);
    expect(merged.byTipsEarned).toEqual([]);
  });
});
