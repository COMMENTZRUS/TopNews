export function StreakBadge({
  days,
  showSingleDay = false,
}: {
  days?: number;
  showSingleDay?: boolean;
}) {
  const n = typeof days === "number" && Number.isFinite(days) ? Math.floor(days) : 0;
  const minDays = showSingleDay ? 1 : 2;
  if (n < minDays) return null;

  return (
    <span
      title={`${n}-day posting/commenting streak on TopNews`}
      style={{
        color: "#d95300",
        fontWeight: 700,
        fontSize: "10px",
        marginLeft: "4px",
        whiteSpace: "nowrap",
      }}
    >
      🔥 {n}d
    </span>
  );
}
