import { Link } from "react-router-dom";
import { HubBrandedLogoImage, TopNewsMenuShell } from "../components/TopNewsMenuShell";
import { HUB_LOGOS } from "../lib/hubLogos";

export default function HubSectionPage({ hub }: { hub: "denizen" | "degen" }) {
  const cfg = HUB_LOGOS[hub];
  return (
    <TopNewsMenuShell
      variant="image"
      hub={hub}
      logo={
        <Link
          to={cfg.to}
          aria-label={cfg.alt}
          style={{ display: "block", width: "100%", height: "100%" }}
        >
          <HubBrandedLogoImage src={cfg.src} alt={cfg.alt} />
        </Link>
      }
    />
  );
}
