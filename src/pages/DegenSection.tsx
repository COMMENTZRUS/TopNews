import { Link } from "react-router-dom";
import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";
import { DEGEN_HUB_LOGO_SRC } from "../lib/degenHubLogoSrc";

const DegenSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      hub="degen"
      logo={
        <Link
          to="/degen"
          aria-label="Top News Degen"
          style={{ display: "block", width: "100%", height: "100%" }}
        >
          <HubBrandedLogoImage src={DEGEN_HUB_LOGO_SRC} alt="Top News Degen" />
        </Link>
      }
    />
  );
};

export default DegenSection;
