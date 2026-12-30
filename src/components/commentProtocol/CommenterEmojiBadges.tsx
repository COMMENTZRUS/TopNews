import { Link } from "react-router-dom";
import type { EarnedEmojiBadge } from "../../lib/commentProtocol/constants";

export const MAX_INLINE_COMMENT_BADGES = 6;

export type CommenterBadgeFilterOptions = {
  /** Exclude `verified_human` / `humanity_verified` when `<HumanityVerifiedBadge>` is shown. */
  excludeHumanityBadge?: boolean;
  /** Exclude `og69_holder` when `<Og69Badge>` is shown. */
  excludeOg69Badge?: boolean;
  /** Exclude `streak_*` badges when `<StreakBadge>` is shown. */
  excludeStreakBadges?: boolean;
  /** Maximum inline emoji badges rendered before showing `+N`. Defaults to 6. */
  maxVisible?: number;
};

export function filterAndCapCommenterBadges(
  badges: EarnedEmojiBadge[] | undefined,
  opts: CommenterBadgeFilterOptions = {},
): {
  visible: EarnedEmojiBadge[];
  overflowCount: number;
  totalFilteredCount: number;
} {
  if (!Array.isArray(badges) || badges.length === 0) {
    return { visible: [], overflowCount: 0, totalFilteredCount: 0 };
  }
  const {
    excludeHumanityBadge = false,
    excludeOg69Badge = false,
    excludeStreakBadges = false,
    maxVisible = MAX_INLINE_COMMENT_BADGES,
  } = opts;

  const deduped: EarnedEmojiBadge[] = [];
  const seen = new Set<string>();
  for (const badge of badges) {
    const rawId = typeof badge?.id === "string" ? badge.id.trim() : "";
    if (!rawId) continue;
    const normId = rawId.toLowerCase();
    const canonicalId = normId === "humanity_verified" ? "verified_human" : normId;
    if (excludeHumanityBadge && canonicalId === "verified_human") continue;
    if (excludeOg69Badge && canonicalId === "og69_holder") continue;
    if (excludeStreakBadges && canonicalId.startsWith("streak_")) continue;
    if (seen.has(canonicalId)) continue;
    seen.add(canonicalId);
    deduped.push(badge);
  }

  const cap = Math.max(0, Math.floor(maxVisible));
  const visible = deduped.slice(0, cap);
  const overflowCount = Math.max(0, deduped.length - visible.length);
  return {
    visible,
    overflowCount,
    totalFilteredCount: deduped.length,
  };
}

type Props = CommenterBadgeFilterOptions & {
  badges?: EarnedEmojiBadge[];
  username?: string;
  /** Wrap badges in a profile link (set false when rendered adjacent to an author profile link). */
  linkToProfile?: boolean;
};

/**
 * Renders a commenter's earned emoji badges inline immediately after their username,
 * excluding badges already displayed as dedicated header pills and capping inline icons
 * to 6 with a subtle `+N` indicator.
 * Used on comments/replies only (never on headline posts).
 */
export function CommenterEmojiBadges({
  badges,
  username,
  linkToProfile = true,
  excludeHumanityBadge = false,
  excludeOg69Badge = false,
  excludeStreakBadges = false,
  maxVisible = MAX_INLINE_COMMENT_BADGES,
}: Props) {
  const { visible, overflowCount, totalFilteredCount } = filterAndCapCommenterBadges(badges, {
    excludeHumanityBadge,
    excludeOg69Badge,
    excludeStreakBadges,
    maxVisible,
  });
  if (visible.length === 0) return null;

  const cleanUsername = username?.trim() || "";
  const totalEarnedCount = Array.isArray(badges) ? badges.length : totalFilteredCount;

  const strip = (
    <span
      className="tn-comment-emoji-badges"
      style={{
        display: "inline-flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "1px",
        marginLeft: "4px",
        verticalAlign: "middle",
        lineHeight: 1,
      }}
    >
      {visible.map((b) => (
        <span
          key={b.id}
          title={b.description ? `${b.name} — ${b.description}` : b.name}
          aria-label={b.name}
          style={{
            fontSize: "9.5px",
            lineHeight: 1,
            display: "inline-block",
          }}
        >
          {b.emoji}
        </span>
      ))}
      {overflowCount > 0 ? (
        <span
          className="tn-comment-emoji-badges-more"
          title={`+${overflowCount} more badge${overflowCount === 1 ? "" : "s"}`}
          style={{
            fontSize: "9px",
            color: "#828282",
            marginLeft: "2px",
            lineHeight: 1,
            whiteSpace: "nowrap",
          }}
        >
          +{overflowCount}
        </span>
      ) : null}
    </span>
  );

  if (linkToProfile && cleanUsername) {
    return (
      <Link
        to={`/user/${encodeURIComponent(cleanUsername)}`}
        style={{ textDecoration: "none" }}
        title={`View ${cleanUsername}'s ${totalEarnedCount} earned badge${totalEarnedCount === 1 ? "" : "s"}`}
      >
        {strip}
      </Link>
    );
  }

  return strip;
}
