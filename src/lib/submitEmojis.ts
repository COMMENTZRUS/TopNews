/** Default headline emoji when none stored or invalid (matches API). */
export const DEFAULT_ITEM_EMOJI = "🙂";

/** Curated picker options; must stay in sync with TopNews-API `item-emoji.ts`. */
export const SUBMIT_EMOJI_CHOICES = [
  "🙂",
  "😀",
  "😊",
  "🤔",
  "👍",
  "🔥",
  "💡",
  "📰",
  "🚀",
  "⚡",
  "🎯",
  "💎",
  "🌐",
  "🤖",
  "📈",
  "📉",
  "❤️",
  "🧠",
  "🛠️",
  "🎵",
  "🏆",
  "✨",
  "❗",
  "💪",
  "🏃",
  "🥗",
] as const;

export function displayItemEmoji(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_ITEM_EMOJI;
  const t = raw.trim();
  if (!t) return DEFAULT_ITEM_EMOJI;
  if ((SUBMIT_EMOJI_CHOICES as readonly string[]).includes(t)) return t;
  return DEFAULT_ITEM_EMOJI;
}
