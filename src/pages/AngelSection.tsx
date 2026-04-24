import { Link } from "react-router-dom";
import denizenHero from "../assets/commentmemes/denizen-hero.png";

/** Full Denizen artwork only — same asset as `Desktop/commentmemes` export */
const AngelSection = () => {
  return (
    <div
      style={{
        minHeight: "100vh",
        boxSizing: "border-box",
        background: "#fff",
        position: "relative",
        display: "flex",
        justifyContent: "center",
        padding: "8px 8px 24px",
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
      <img
        src={denizenHero}
        alt="Top News Denizen"
        width={1920}
        height={1080}
        loading="eager"
        decoding="async"
        style={{
          width: "min(100%, 960px)",
          height: "auto",
          display: "block",
        }}
      />
    </div>
  );
};

export default AngelSection;
