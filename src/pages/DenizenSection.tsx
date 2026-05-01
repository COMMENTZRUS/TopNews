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
        <HubBrandedLogoImage
          src={DENIZEN_HUB_LOGO_SRC}
          alt="Top News Denizen"
          zoom={1.48}
          yOffset={2}
          growToFillSlot={false}
        />
      }
    />
  );
};

export default DenizenSection;
