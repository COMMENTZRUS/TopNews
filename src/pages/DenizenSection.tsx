import {
  HubBrandedLogoImage,
  TopNewsMenuShell,
} from "../components/TopNewsMenuShell";

/**
 * Prefer an image in `src/assets/commentmemes/` (including subfolders):
 * - Filename looks like a ChatGPT export (e.g. "ChatGPT Image.png"), or
 * - Exactly one file besides `logo-degen.png`.
 * That file must be committed (`git add`) — local-only files do not ship to Vercel.
 * Fallback: `public/denizen-hub-logo.png`.
 */
const commentmemeImages = import.meta.glob("../assets/commentmemes/**/*.{png,jpg,jpeg,webp}", {
  eager: true,
  import: "default",
}) as Record<string, string>;

function commentmemeBasename(path: string): string {
  const seg = path.split(/[/\\]/);
  return (seg[seg.length - 1] ?? path).toLowerCase();
}

function isLikelyChatgptExportPath(path: string): boolean {
  const b = commentmemeBasename(path);
  const full = path.toLowerCase();
  return (
    b.includes("chatgpt") ||
    /\bchat\s*gpt\b/.test(b) ||
    /\bchat\s*gpt\b/.test(full) ||
    (b.includes("gpt") && b.includes("image"))
  );
}

function resolveFromCommentmemes(): string | null {
  const entries = Object.entries(commentmemeImages).filter(([path]) => !/logo-degen/i.test(path));
  const chat = entries.find(([path]) => isLikelyChatgptExportPath(path));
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
