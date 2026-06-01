const CP = import.meta.env.VITE_COMMENT_PROTOCOL_URL?.trim() || "https://commentprotocol.com";

type Props = {
  wallet?: string;
  humanityTier?: number;
};

export function WorldIdVerifyLink({ wallet, humanityTier = 0 }: Props) {
  if (humanityTier >= 3) {
    return (
      <span style={{ fontSize: 10, color: "#14b87a", marginLeft: 8 }} title="World ID verified">
        ✓ World ID
      </span>
    );
  }
  if (!wallet) return null;

  const href = `${CP.replace(/\/$/, "")}/humanity`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      style={{ fontSize: 10, color: "#828282", marginLeft: 8, textDecoration: "underline" }}
      title="Upgrade to verified human (tier 3) via World ID"
    >
      verify human
    </a>
  );
}
