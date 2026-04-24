import { AlternateMenuHeroImg } from "../components/AlternateMenuHeroImg";
import { AlternateHubNavFlanked } from "../components/CategoryHubNav";

/** From Desktop/commentmemes — “Copy of Copy of Copy of Untitled Design.png” */
const DENIZEN_HERO_SRC = "/commentmemes/denizen-hero.png?v=2";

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
      <AlternateMenuHeroImg
        src={DENIZEN_HERO_SRC}
        alt="Top News Denizen — pixel angel mascot and title"
      />

      <AlternateHubNavFlanked current="angel" />
    </div>
  );
};

export default AngelSection;
