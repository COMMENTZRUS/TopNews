import { Link } from "react-router-dom";
import { AlternateHubNavFlanked } from "../components/CategoryHubNav";

/** Pixel-style angel avatar — halo, wings, orange hair, specs (original art) */
function DenizenPixelAngel() {
  const P: [number, number, number, number, string][] = [
    /* halo glow */
    [5, 0, 4, 1, "#fef9c3"],
    [4, 1, 6, 1, "#fef08a"],
    [3, 2, 8, 1, "#fde047"],
    [4, 3, 6, 1, "#facc15"],
    /* wings */
    [0, 8, 2, 6, "#f8fafc"],
    [1, 7, 2, 1, "#e2e8f0"],
    [12, 8, 2, 6, "#f8fafc"],
    [11, 7, 2, 1, "#e2e8f0"],
    [0, 9, 1, 4, "#cbd5e1"],
    [13, 9, 1, 4, "#cbd5e1"],
    /* hair */
    [5, 5, 4, 2, "#ea580c"],
    [4, 6, 6, 1, "#c2410c"],
    [6, 4, 2, 1, "#f97316"],
    /* face */
    [5, 7, 4, 5, "#fde4cf"],
    [4, 9, 1, 2, "#fde4cf"],
    [9, 9, 1, 2, "#fde4cf"],
    /* glasses */
    [5, 8, 1, 1, "#1e293b"],
    [7, 8, 1, 1, "#1e293b"],
    [5, 9, 3, 1, "#334155"],
    /* smile */
    [6, 11, 2, 1, "#be123c"],
    /* shirt */
    [4, 12, 6, 4, "#e0f2fe"],
    [5, 13, 4, 2, "#bae6fd"],
  ];
  return (
    <svg
      width={112}
      height={144}
      viewBox="0 0 14 18"
      shapeRendering="crispEdges"
      aria-hidden
      style={{ flexShrink: 0 }}
    >
      {P.map(([x, y, w, h, fill], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} fill={fill} />
      ))}
    </svg>
  );
}

/** Alternate “Top News Denizen” hub — reached from 😇 on the classic menu */
const AngelSection = () => {
  return (
    <div
      style={{
        minHeight: "100vh",
        width: "100%",
        boxSizing: "border-box",
        background: "#fff",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "clamp(16px, 4vw, 40px) 16px 32px",
        fontFamily:
          'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <header
        style={{
          display: "flex",
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "center",
          gap: "clamp(12px, 4vw, 28px)",
          marginBottom: "clamp(20px, 5vw, 40px)",
          maxWidth: "960px",
        }}
      >
        <DenizenPixelAngel />
        <div
          style={{
            textAlign: "center",
            color: "#0a0a0a",
            lineHeight: 1.05,
          }}
        >
          <div
            style={{
              fontSize: "clamp(2rem, 5vw, 3.25rem)",
              fontWeight: 800,
              letterSpacing: "-0.02em",
            }}
          >
            Top News
          </div>
          <div
            style={{
              fontSize: "clamp(2.35rem, 6vw, 3.85rem)",
              fontWeight: 800,
              letterSpacing: "-0.03em",
            }}
          >
            Denizen
          </div>
        </div>
      </header>

      <AlternateHubNavFlanked current="angel" />

      <Link
        to="/"
        style={{
          marginTop: "36px",
          fontSize: "15px",
          color: "#525252",
        }}
      >
        Classic TopNews menu
      </Link>
    </div>
  );
};

export default AngelSection;
