import { Link } from "react-router-dom";
import { AlternateHubNavFlanked } from "../components/CategoryHubNav";

/** Blue “portal monster” tile — original SVG, evokes slime + multi-eye vibe */
function DegenMonsterIcon() {
  return (
    <svg
      width={112}
      height={112}
      viewBox="0 0 120 120"
      aria-hidden
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="dmBlue" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#1d4ed8" />
        </linearGradient>
      </defs>
      <rect
        x="8"
        y="8"
        width="104"
        height="104"
        rx="18"
        fill="url(#dmBlue)"
      />
      <ellipse cx="32" cy="38" rx="14" ry="10" fill="#7c3aed" opacity={0.45} />
      <ellipse cx="88" cy="72" rx="12" ry="9" fill="#6d28d9" opacity={0.4} />
      <ellipse cx="78" cy="28" rx="10" ry="8" fill="#5b21b6" opacity={0.35} />
      {/* Horns */}
      <path
        d="M28 14 Q22 4 14 8 Q20 12 26 18 Z"
        fill="#facc15"
        stroke="#ca8a04"
        strokeWidth={0.5}
      />
      <path
        d="M92 14 Q98 4 106 8 Q100 12 94 18 Z"
        fill="#facc15"
        stroke="#ca8a04"
        strokeWidth={0.5}
      />
      {/* Eyes */}
      {[
        [38, 44, 10, 7],
        [62, 36, 9, 6],
        [82, 48, 8, 6],
        [48, 68, 11, 7],
        [72, 76, 9, 6],
      ].map(([cx, cy, rx, ry], i) => (
        <g key={i}>
          <ellipse
            cx={cx as number}
            cy={cy as number}
            rx={rx as number}
            ry={ry as number}
            fill="#4ade80"
          />
          <rect
            x={(cx as number) - 1.5}
            y={(cy as number) - 4}
            width={3}
            height={8}
            rx={1}
            fill="#0f172a"
          />
        </g>
      ))}
      {/* White up arrow */}
      <path d="M60 34 L76 58 H68 V86 H52 V58 H44 Z" fill="#fff" />
      {/* Slime drips */}
      <path
        d="M22 102 Q24 114 26 118 Q28 112 30 118 Q32 108 34 114 Q36 120 38 112 L40 102 Z"
        fill="#22c55e"
        opacity={0.9}
      />
      <path
        d="M52 104 Q54 118 58 120 Q60 112 64 118 Q66 108 70 114 Q72 118 76 112 L78 104 Z"
        fill="#16a34a"
        opacity={0.85}
      />
      <path
        d="M88 102 Q90 116 94 118 Q96 110 100 116 Q102 108 106 114 L108 102 Z"
        fill="#4ade80"
        opacity={0.88}
      />
    </svg>
  );
}

/** Stylized grinning ape — original artwork, not a specific NFT */
function DegenApeIcon() {
  return (
    <svg
      width={130}
      height={150}
      viewBox="0 0 140 160"
      aria-hidden
      style={{ flexShrink: 0 }}
    >
      {/* Beanie */}
      <path
        d="M28 52 Q70 8 112 52 Q108 58 70 62 Q32 58 28 52 Z"
        fill="#facc15"
        stroke="#ca8a04"
        strokeWidth={1}
      />
      {/* Ears */}
      <ellipse cx="26" cy="78" rx="12" ry="14" fill="#ea580c" />
      <ellipse cx="114" cy="78" rx="12" ry="14" fill="#ea580c" />
      {/* Head fur */}
      <ellipse cx="70" cy="88" rx="48" ry="44" fill="#f97316" />
      {/* Face */}
      <ellipse cx="70" cy="92" rx="38" ry="36" fill="#a3b86c" />
      {/* Sunglasses */}
      <rect x="36" y="72" width="28" height="16" rx="4" fill="#dc2626" />
      <rect x="76" y="72" width="28" height="16" rx="4" fill="#dc2626" />
      <rect x="64" y="76" width="12" height="8" fill="#991b1b" />
      {/* Grin */}
      <path
        d="M42 108 Q70 132 98 108 Q70 118 42 108 Z"
        fill="#fef3c7"
        stroke="#0f172a"
        strokeWidth={1.2}
      />
      {[48, 58, 68, 78, 88].map((x) => (
        <rect
          key={x}
          x={x}
          y={108}
          width={4}
          height={10}
          rx={1}
          fill="#fff"
        />
      ))}
      {/* Neck */}
      <rect x="54" y="124" width="32" height="14" fill="#a3b86c" />
      {/* Shirt */}
      <rect x="34" y="138" width="72" height="22" rx="4" fill="#0f172a" />
      {/* Ribcage + heart */}
      <path
        d="M52 148 Q70 138 88 148 M58 152 Q70 144 82 152 M60 156 Q70 150 80 156"
        stroke="#f472b6"
        strokeWidth={2}
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M70 150 Q64 146 64 152 Q64 158 70 162 Q76 158 76 152 Q76 146 70 150 Z"
        fill="#fbcfe8"
        stroke="#db2777"
        strokeWidth={0.8}
      />
    </svg>
  );
}

/** Alternate “Top News Degen” hub — reached from 😈 on the classic menu */
const DemonSection = () => {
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
          gap: "clamp(12px, 4vw, 36px)",
          marginBottom: "clamp(20px, 5vw, 40px)",
          maxWidth: "960px",
        }}
      >
        <DegenMonsterIcon />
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
            Degen
          </div>
        </div>
        <DegenApeIcon />
      </header>

      <AlternateHubNavFlanked current="demon" />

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

export default DemonSection;
