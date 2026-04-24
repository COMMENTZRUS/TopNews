import type { CSSProperties } from "react";
import { Link } from "react-router-dom";

export const hubSideLinkStyle: CSSProperties = {
  color: "#000",
  textDecoration: "none",
  fontSize: "clamp(28px, 4vw, 40px)",
  lineHeight: 1,
  flexShrink: 0,
  padding: "4px 8px",
  display: "inline-flex",
  alignItems: "center",
  gap: "2px",
};

/** Shared three-row category strip for alternate angel / demon menus */
export function CategoryNavBlock() {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        flex: "1 1 auto",
        minWidth: 0,
        fontSize: "36px",
        fontFamily: "auto",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          justifyContent: "center",
        }}
      >
        <div style={{ color: "#053eff", margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "#053eff", margin: "5px" }} href="/crypto">
            <u>Crypto</u>
          </a>
        </div>
        <div style={{ margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "#9333ea", margin: "5px" }} href="/ai">
            <u>AI</u>
          </a>
        </div>
        <div style={{ margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "green", margin: "5px" }} href="/memecoins">
            <u>Memecoins</u>
          </a>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          justifyContent: "center",
        }}
      >
        <div style={{ margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "#f87171", margin: "5px" }} href="/depin">
            <u>DePIN</u>
          </a>
        </div>
        <div style={{ margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "#ca8a04", margin: "5px" }} href="/nft">
            <u>NFT</u>
          </a>
        </div>
        <div style={{ margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "#fb923c", margin: "5px" }} href="/desci">
            <u>DeSci</u>
          </a>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          justifyContent: "center",
        }}
      >
        <div style={{ margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "#0f172a", margin: "5px" }} href="/film">
            <u>Film</u>
          </a>
        </div>
        <div style={{ margin: "5px", marginLeft: "0px" }}>
          <a style={{ color: "#dc2626", margin: "5px" }} href="/gaming">
            <u>Gaming</u>
          </a>
        </div>
      </div>
    </div>
  );
}

type AlternateHubNavProps = {
  current: "angel" | "demon";
};

const CLASSIC_MENU_ARIA = "Back to classic TopNews menu";

/** On each alternate hub, the “home” side uses a neutral smiley → `/` (no redundant angel/demon). */
export function AlternateHubNavFlanked({ current }: AlternateHubNavProps) {
  const leftIsClassic = current === "angel";
  const rightIsClassic = current === "demon";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        width: "min(92vw, 820px)",
        gap: "8px",
      }}
    >
      {leftIsClassic ? (
        <Link
          to="/"
          style={hubSideLinkStyle}
          aria-label={CLASSIC_MENU_ARIA}
        >
          <span aria-hidden>{"<"}</span>
          <span aria-hidden>🙂</span>
        </Link>
      ) : (
        <Link
          to="/angel"
          style={hubSideLinkStyle}
          aria-label="Top News Denizen (angel menu)"
        >
          <span aria-hidden>{"<"}</span>
          <span aria-hidden>😇</span>
        </Link>
      )}
      <CategoryNavBlock />
      {rightIsClassic ? (
        <Link
          to="/"
          style={hubSideLinkStyle}
          aria-label={CLASSIC_MENU_ARIA}
        >
          <span aria-hidden>🙂</span>
          <span aria-hidden>{">"}</span>
        </Link>
      ) : (
        <Link
          to="/demon"
          style={hubSideLinkStyle}
          aria-label="Top News Degen (demon menu)"
        >
          <span aria-hidden>😈</span>
          <span aria-hidden>{">"}</span>
        </Link>
      )}
    </div>
  );
}
