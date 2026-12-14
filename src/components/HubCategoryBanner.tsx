import { Link } from "react-router-dom";
import { HUB_LOGOS } from "../lib/hubLogos";
import { HubBrandedLogoImage, hubLogoSlotDenizenStyle } from "./TopNewsMenuShell";

export function HubCategoryBanner({ hub }: { hub: "denizen" | "degen" }) {
  const cfg = HUB_LOGOS[hub];
  return (
    <div style={{ margin: "0 auto 2px", width: "100%", maxWidth: "1000px", minWidth: 0 }}>
      <div aria-label={cfg.alt} style={hubLogoSlotDenizenStyle}>
        <Link
          to={cfg.to}
          aria-label={`Back to ${cfg.alt}`}
          style={{ display: "block", width: "100%", height: "auto", cursor: "pointer" }}
        >
          <HubBrandedLogoImage
            src={cfg.src}
            alt={cfg.alt}
            zoom={1.48}
            yOffset={0}
            growToFillSlot={false}
          />
        </Link>
      </div>
    </div>
  );
}
