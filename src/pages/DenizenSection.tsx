import denizenHubLogo from "../assets/commentmemes/denizen-hub-logo.png";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

/**
 * Hub art for `/denizen` — replace the image file in git to change the logo:
 * `src/assets/commentmemes/denizen-hub-logo.png` (re-run build after swapping).
 */
const DenizenSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      hub="denizen"
      logo={
        <HubBrandedLogoImage
          src={denizenHubLogo}
          alt="Top News Denizen"
          zoom={1.08}
          yOffset={6}
        />
      }
    />
  );
};

export default DenizenSection;
