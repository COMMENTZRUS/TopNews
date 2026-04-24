import { Link } from "react-router-dom";
import denizenHero from "../assets/commentmemes/denizen-hero.png";

/**
 * Angel route: horizontal **Top News Denizen** logo (pixel angel + type)
 * from `denizen-hero.png` — top crop of the 1920×1080 source, same pattern as `/demon`.
 */
const AngelSection = () => {
  return (
    <div
      style={{
        minHeight: "100vh",
        boxSizing: "border-box",
        background: "#fff",
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
    >
      <Link
        to="/"
        style={{
          position: "absolute",
          top: 10,
          left: 10,
          zIndex: 2,
          fontSize: "13px",
          color: "#737373",
          textDecoration: "none",
        }}
        aria-label="Back to home"
      >
        ← Home
      </Link>
      <div
        style={{
          width: "min(100%, 920px)",
          height: "clamp(150px, 24vw, 260px)",
          overflow: "hidden",
        }}
      >
        <img
          src={denizenHero}
          alt="Top News Denizen — angel mascot and title"
          width={1920}
          height={1080}
          loading="eager"
          decoding="async"
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "top center",
            display: "block",
          }}
        />
      </div>
    </div>
  );
};

export default AngelSection;
