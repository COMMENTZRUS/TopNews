import { AlternateMenuHeroImg } from "../components/AlternateMenuHeroImg";
import { AlternateHubNavFlanked } from "../components/CategoryHubNav";

/** From Desktop/commentmemes — “Copy of Copy of Copy of Copy of Untitled Design(1).png” */
const DEGEN_HERO_SRC = "/commentmemes/degen-hero.png?v=2";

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
      <AlternateMenuHeroImg
        src={DEGEN_HERO_SRC}
        alt="Top News Degen — pixel monster and ape artwork and title"
      />

      <AlternateHubNavFlanked current="demon" />
    </div>
  );
};

export default DemonSection;
