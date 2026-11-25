import { Link } from "react-router-dom";

export function Og69Badge({ verified }: { verified?: boolean }) {
  if (!verified) return null;
  return (
    <Link
      to="/a-rich-mans-news"
      title="Verified Original Sixty Nine NFT Holder"
      style={{
        color: "#ff6600",
        fontWeight: 700,
        fontSize: "9px",
        marginLeft: "4px",
        textDecoration: "none",
        letterSpacing: "0.02em",
      }}
    >
      [OG69]
    </Link>
  );
}
