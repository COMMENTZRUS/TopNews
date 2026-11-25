import { Link } from "react-router-dom";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";
import { DENIZEN_HUB_LOGO_SRC } from "../lib/denizenHubLogoSrc";

const DenizenSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      hub="denizen"
      logo={
        <Link
          to="/denizen"
          aria-label="Top News Denizen"
          style={{ display: "block", width: "100%", height: "100%" }}
        >
          <HubBrandedLogoImage src={DENIZEN_HUB_LOGO_SRC} alt="Top News Denizen" />
        </Link>
      }
    />
  );
};

export default DenizenSection;
