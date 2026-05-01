import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

/**
 * Vite: glob every `commentmemes` image, then pick a URL at build time.
 * - Skip `logo-degen.png`.
 * - Prefer **any** file that is *not* named `logo-denizen.*` (e.g. a ChatGPT export) so a new
 *   logo is used as soon as you add it to this folder; otherwise use `logo-denizen.png`.
 */
const commentmemeHubImages = import.meta.glob("../assets/commentmemes/*.{png,jpg,jpeg,webp}", {
  eager: true,
  import: "default",
}) as Record<string, string>;

const LEGACY_DENIZEN = /[/\\]logo-denizen\.(png|jpe?g|webp)$/i;

function resolveDenizenLogoUrl(): string {
  const entries = Object.entries(commentmemeHubImages).filter(
    ([path]) => !/logo-degen/i.test(path),
  );
  const notLegacy = entries.filter(([path]) => !LEGACY_DENIZEN.test(path));
  if (notLegacy.length > 0) {
    const pChat = notLegacy.find(([path]) => {
      const p = path.toLowerCase();
      return (
        p.includes("chatgpt") ||
        /\bchat\b.*\bgpt\b/.test(p) ||
        (p.includes("gpt") && p.includes("image"))
      );
    });
    if (pChat) return pChat[1];
    notLegacy.sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: "base" }));
    return notLegacy[0][1];
  }
  return entries.find(([path]) => LEGACY_DENIZEN.test(path))?.[1] ?? "";
}

const DenizenSection = () => {
  const logoDenizen = resolveDenizenLogoUrl();
  return (
    <TopNewsMenuShell
      variant="image"
      hub="denizen"
      logo={
        <HubBrandedLogoImage
          src={logoDenizen}
          alt="Top News Denizen"
          zoom={1.08}
          yOffset={6}
        />
      }
    />
  );
};

export default DenizenSection;
