import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

/**
 * Prefer a ChatGPT export (or any single extra image) in `src/assets/commentmemes/`.
 * Otherwise use `public/denizen-hub-logo.png` (with deploy SHA for cache bust).
 */
const commentmemeImages = import.meta.glob("../assets/commentmemes/*.{png,jpg,jpeg,webp}", {
  eager: true,
  import: "default",
}) as Record<string, string>;

function resolveFromCommentmemes(): string | null {
  const entries = Object.entries(commentmemeImages).filter(([path]) => !/logo-degen/i.test(path));
  const chat = entries.find(([path]) => {
    const p = path.toLowerCase();
    return (
      p.includes("chatgpt") ||
      /\bchat\b.*\bgpt\b/.test(p) ||
      (p.includes("gpt") && p.includes("image"))
    );
  });
  if (chat) return chat[1];
  if (entries.length === 1) return entries[0][1];
  return null;
}

const PUBLIC_DENIZEN =
  __GIT_COMMIT__.length > 0
    ? `/denizen-hub-logo.png?v=${encodeURIComponent(__GIT_COMMIT__.slice(0, 12))}`
    : "/denizen-hub-logo.png";

const DENIZEN_HUB_LOGO_SRC = resolveFromCommentmemes() ?? PUBLIC_DENIZEN;

const DenizenSection = () => {
  return (
    <TopNewsMenuShell
      variant="image"
      hub="denizen"
      logo={
        <HubBrandedLogoImage
          src={DENIZEN_HUB_LOGO_SRC}
          alt="Top News Denizen"
          zoom={1.08}
          yOffset={6}
        />
      }
    />
  );
};

export default DenizenSection;
