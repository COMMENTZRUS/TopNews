import { DENIZEN_HUB_LOGO_SRC } from "../lib/denizenHubLogoSrc";
import { HubBrandedLogoImage, hubLogoSlotDenizenStyle } from "./TopNewsMenuShell";

/**
 * Denizen sub-routes (`/denizen/...`) use {@link CategoryInstancePage}, not {@link DenizenSection},
 * so the full-screen hub shell never mounts there. This block repeats the enlarged logo treatment
 * so typography/spacing updates are visible on category pages too.
 */
export function DenizenCategoryBanner() {
  return (
    <div style={{ margin: "0 auto 2px", width: "100%", maxWidth: "1000px" }}>
      <div aria-label="Top News Denizen" style={hubLogoSlotDenizenStyle}>
        <HubBrandedLogoImage
          src={DENIZEN_HUB_LOGO_SRC}
          alt="Top News Denizen"
          zoom={1.48}
          yOffset={2}
          growToFillSlot={false}
          cropBottomPercent={9}
        />
      </div>
    </div>
  );
}
