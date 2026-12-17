import { Link } from "react-router-dom";
import type { EarnedEmojiBadge } from "../../lib/commentProtocol/constants";

type Props = {
  badges?: EarnedEmojiBadge[];
  username?: string;
};

/**
 * Renders a commenter's earned emoji badges inline immediately after their username.
 * Used on comments/replies only (never on headline posts).
 */
export function CommenterEmojiBadges({ badges, username }: Props) {
  if (!Array.isArray(badges) || badges.length === 0) return null;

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
      {badges.map((b) => (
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
    </span>
  );

  if (username?.trim()) {
    return (
      <Link
        to={`/user/${encodeURIComponent(username.trim())}`}
        style={{ textDecoration: "none" }}
        title={`View ${username.trim()}'s ${badges.length} earned badge${badges.length === 1 ? "" : "s"}`}
      >
        {strip}
      </Link>
    );
  }

  return strip;
}
