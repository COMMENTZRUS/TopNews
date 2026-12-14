import degenLogoWebp from "../assets/commentmemes/logo-degen.webp";
import denizenLogoWebp from "../assets/commentmemes/newdezlogoM.webp";

export const HUB_LOGOS: Record<"denizen" | "degen", { src: string; alt: string; to: string }> = {
  denizen: {
    src: denizenLogoWebp,
    alt: "Top News Denizen",
    to: "/denizen",
  },
  degen: {
    src: degenLogoWebp,
    alt: "Top News Degen",
    to: "/degen",
  },
};
