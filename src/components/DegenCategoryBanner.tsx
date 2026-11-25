import { Link } from "react-router-dom";
import { DEGEN_HUB_LOGO_SRC } from "../lib/degenHubLogoSrc";
import { HubBrandedLogoImage, hubLogoSlotDenizenStyle } from "./TopNewsMenuShell";

/**
 * Degen sub-routes (`/degen/...`) use {@link CategoryInstancePage}, not {@link DegenSection},
 * so the full-screen hub shell never mounts there. Clicking the logo returns to `/degen`.
 */
export function DegenCategoryBanner() {
  return (
    <div style={{ margin: "0 auto 2px", width: "100%", maxWidth: "1000px", minWidth: 0 }}>
      <div aria-label="Top News Degen" style={hubLogoSlotDenizenStyle}>
        <Link
          to="/degen"
          aria-label="Back to Top News Degen"
          style={{ display: "block", width: "100%", height: "auto", cursor: "pointer" }}
        >
          <HubBrandedLogoImage
            src={DEGEN_HUB_LOGO_SRC}
            alt="Top News Degen"
            zoom={1.48}
            yOffset={0}
            growToFillSlot={false}
          />
        </Link>
      </div>
    </div>
  );
}
