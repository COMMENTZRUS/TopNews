import { DEGEN_HUB_LOGO_SRC } from "../lib/degenHubLogoSrc";
import { HubBrandedLogoImage, hubLogoSlotDenizenStyle } from "./TopNewsMenuShell";

/**
 * Degen sub-routes (`/degen/...`) use {@link CategoryInstancePage}, not {@link DegenSection},
 * so the full-screen hub shell never mounts there. Repeat the hub logo above the colored
 * category bar, matching {@link DenizenCategoryBanner} on Denizen instance pages.
 */
export function DegenCategoryBanner() {
  return (
    <div style={{ margin: "0 auto 2px", width: "100%", maxWidth: "1000px", minWidth: 0 }}>
      <div aria-label="Top News Degen" style={hubLogoSlotDenizenStyle}>
        <HubBrandedLogoImage
          src={DEGEN_HUB_LOGO_SRC}
          alt="Top News Degen"
          zoom={1.48}
          yOffset={0}
          growToFillSlot={false}
        />
      </div>
    </div>
  );
}
