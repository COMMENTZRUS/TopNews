import { Link } from "react-router-dom";
import degenHero from "../assets/commentmemes/degen-hero.png";

/**
 * Demon route: horizontal **Top News Degen** logo (monster + type + ape)
 * from `degen-hero.png` — top crop of the 1920×1080 source to match the banner.
 */
const DemonSection = () => {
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
          src={degenHero}
          alt="Top News Degen — monster, title, and ape"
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

export default DemonSection;
