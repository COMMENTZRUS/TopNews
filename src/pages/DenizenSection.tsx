import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

/** Prefer a ChatGPT-export (or similar) filename in `commentmemes`; else legacy `logo-denizen.png`. */
const commentmemeHubImages = import.meta.glob("../assets/commentmemes/*.{png,jpg,jpeg,webp}", {
  eager: true,
  import: "default",
}) as Record<string, string>;

function resolveDenizenLogoUrl(): string {
  const entries = Object.entries(commentmemeHubImages).filter(
    ([path]) => !/logo-degen/i.test(path),
  );
  const preferred = entries.find(([path]) => {
    const p = path.toLowerCase();
    return (
      p.includes("chatgpt") ||
      /\bchat\b.*\bgpt\b/.test(p) ||
      (p.includes("gpt") && p.includes("image"))
    );
  });
  if (preferred) return preferred[1];
  const legacy = entries.find(([path]) => /logo-denizen/i.test(path));
  return legacy?.[1] ?? "";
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
