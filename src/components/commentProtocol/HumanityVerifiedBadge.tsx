type Props = {
  verified?: boolean;
};

export function HumanityVerifiedBadge({ verified }: Props) {
  if (!verified) return null;
  return (
    <span
      style={{
        fontSize: "10px",
        color: "#0d7a4f",
        marginLeft: "6px",
        fontWeight: 700,
        whiteSpace: "nowrap",
      }}
      title="Verified human via Humanity Protocol hand scan"
    >
      🖐️ Humanity
    </span>
  );
}
