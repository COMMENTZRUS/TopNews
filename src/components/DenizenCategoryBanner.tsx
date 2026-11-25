import { Link } from "react-router-dom";
import { DENIZEN_HUB_LOGO_SRC } from "../lib/denizenHubLogoSrc";
import { HubBrandedLogoImage, hubLogoSlotDenizenStyle } from "./TopNewsMenuShell";

/**
 * Denizen sub-routes (`/denizen/...`) use {@link CategoryInstancePage}, not {@link DenizenSection},
 * so the full-screen hub shell never mounts there. Clicking the logo returns to `/denizen`.
 */
export function DenizenCategoryBanner() {
  return (
    <div style={{ margin: "0 auto 2px", width: "100%", maxWidth: "1000px" }}>
      <div aria-label="Top News Denizen" style={hubLogoSlotDenizenStyle}>
        <Link
          to="/denizen"
          aria-label="Back to Top News Denizen"
          style={{ display: "block", width: "100%", height: "auto", cursor: "pointer" }}
        >
          <HubBrandedLogoImage
            src={DENIZEN_HUB_LOGO_SRC}
            alt="Top News Denizen"
            zoom={1.48}
            yOffset={0}
            growToFillSlot={false}
          />
        </Link>
      </div>
    </div>
  );
}
