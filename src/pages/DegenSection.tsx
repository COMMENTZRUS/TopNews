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
      logo={<HubBrandedLogoImage src={DEGEN_HUB_LOGO_SRC} alt="Top News Degen" />}
    />
  );
};

export default DegenSection;
