/**
 * Resolves the Degen hub logo the same way as production builds on Linux: any matching
 * filename in `commentmemes/` (case-insensitive), else `public/degen-hub-logo.png`.
 *
 * A static `import "./logo-degen.png"` breaks on Vercel when the repo file uses different casing.
 */
const commentmemeImages = import.meta.glob("../assets/commentmemes/**/*.{png,jpg,jpeg,webp}", {
  eager: true,
  import: "default",
}) as Record<string, string>;

function commentmemeBasename(path: string): string {
  const seg = path.split(/[/\\]/);
  return (seg[seg.length - 1] ?? path).toLowerCase();
}

function isDegenLogoBasename(b: string): boolean {
  return (
    /^logo[-_]?degen\.(png|jpe?g|webp)$/.test(b) ||
    /^degen[-_]logo\.(png|jpe?g|webp)$/.test(b)
  );
}

function resolveFromCommentmemes(): string | null {
  const hit = Object.entries(commentmemeImages).find(([path]) =>
    isDegenLogoBasename(commentmemeBasename(path)),
  );
  return hit ? hit[1] : null;
}

const PUBLIC_DEGEN =
  __GIT_COMMIT__.length > 0
    ? `/degen-hub-logo.png?v=${encodeURIComponent(__GIT_COMMIT__.slice(0, 12))}`
    : "/degen-hub-logo.png";

export const DEGEN_HUB_LOGO_SRC = resolveFromCommentmemes() ?? PUBLIC_DEGEN;
