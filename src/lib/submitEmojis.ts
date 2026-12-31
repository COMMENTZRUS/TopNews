/** Default headline emoji when none stored or invalid (matches API). */
export const DEFAULT_ITEM_EMOJI = "🙂";

/** Quick-pick row (title hints only reorder this set). Full Unicode emojis are allowed via the picker. */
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
  "😂",
  "🥹",
  "😭",
  "😅",
  "🙏",
  "👀",
  "💀",
  "🎮",
  "🎬",
  "📺",
  "🔬",
  "🧬",
  "💊",
  "🌱",
  "⚙️",
  "🔗",
  "💸",
  "🎨",
  "📱",
  "🎉",
  "🍕",
  "☕",
  "🌍",
  "⭐",
  "🌙",
  "✈️",
  "🚗",
  "🔑",
  "🧩",
  "📦",
  "🤝",
  "💯",
  "🙌",
  "👏",
  "🌈",
  "🔒",
  "📚",
  "🧪",
  "📌",
  "🎲",
  "🏠",
  "🫶",
  "🥳",
  "😎",
  "🤯",
  "🫡",
] as const;

const MAX_HEADLINE_EMOJI_UTF16_UNITS = 32;
const FLAG_PAIR_RE = /^\p{Regional_Indicator}{2}$/u;
const KEYCAP_RE = /^[0-9#*]\uFE0F?\u20E3$/u;
const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;

const GRAPHEME_SEGMENTER: Intl.Segmenter | null = (() => {
  try {
    if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
      return new Intl.Segmenter(undefined, { granularity: "grapheme" });
    }
  } catch {
    /* ignore */
  }
  return null;
})();

/**
 * True if `raw` is a single user-perceived emoji (one grapheme cluster) made of emoji pictographics,
 * regional-indicator flag pairs, or keycap sequences.
 * Allows ZWJ sequences, skin tones, flags, keycaps, variation selector-16, etc.
 */
export function isAllowedHeadlineEmoji(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const s = raw.trim();
  if (!s || s.length > MAX_HEADLINE_EMOJI_UTF16_UNITS) return false;
  try {
    if (GRAPHEME_SEGMENTER) {
      const parts = [...GRAPHEME_SEGMENTER.segment(s)];
      if (parts.length !== 1) return false;
      const g = parts[0].segment;
      const isEmojiGrapheme =
        EXTENDED_PICTOGRAPHIC_RE.test(g) || FLAG_PAIR_RE.test(g) || KEYCAP_RE.test(g);
      if (!isEmojiGrapheme) return false;
      if ([...g].some((ch) => {
        const cp = ch.codePointAt(0) ?? 0;
        return (cp >= 0 && cp <= 0x1f) || cp === 0x7f;
      })) return false;
      return true;
    }
  } catch {
    /* ignore */
  }
  return (SUBMIT_EMOJI_CHOICES as readonly string[]).includes(s);
}

/**
 * Lowercase substrings; if the title contains a keyword, that emoji scores higher in the quick-pick row.
 */
const EMOJI_TITLE_KEYWORDS: Record<(typeof SUBMIT_EMOJI_CHOICES)[number], readonly string[]> = {
  "🙂": ["update", "note", "hello", "hi"],
  "😀": ["happy", "celebrate", "party", "fun", "joy", "won", "win"],
  "😊": ["thanks", "thank", "welcome", "nice", "kind"],
  "🤔": ["why", "debate", "wonder", "question", "hmm", "think", "maybe"],
  "👍": ["good", "great", "solid", "approve", "support", "agree", "yes"],
  "🔥": ["hot", "hype", "viral", "burn", "spicy", "wild"],
  "💡": ["idea", "tip", "insight", "learn", "clever", "hack", "guide", "how"],
  "📰": ["news", "report", "journalist", "press", "media", "announces", "says", "coverage", "headline", "story"],
  "🚀": ["launch", "ship", "startup", "moon", "space", "nasa", "rocket", "ipo"],
  "⚡": ["fast", "quick", "speed", "instant", "flash", "latency"],
  "🎯": ["target", "goal", "aim", "focus", "precision", "accuracy"],
  "💎": ["diamond", "gem", "bluechip", "premium", "rare", "bitcoin", "ethereum", "defi", "token"],
  "🌐": ["global", "world", "network", "internet", "web3", "online", "worldwide"],
  "🤖": ["ai", "robot", "bot", "llm", "gpt", "machine", "autonomous", "model"],
  "📈": ["rally", "surge", "gains", "growth", "profit", "record high"],
  "📉": ["crash", "drop", "fall", "loss", "slump", "down", "bear"],
  "❤️": ["love", "heart", "charity", "care", "donate", "fundraiser"],
  "🧠": ["brain", "mind", "psychology", "cognitive", "study", "neuro"],
  "🛠️": ["fix", "build", "tool", "engineer", "devops", "patch", "release"],
  "🎵": ["music", "song", "album", "audio", "band", "spotify", "concert"],
  "🏆": ["award", "best", "champion", "trophy", "wins", "first", "prize"],
  "✨": ["new", "magic", "shiny", "polish", "fresh", "launch day"],
  "❗": ["breaking", "urgent", "alert", "important", "warning", "must read"],
  "💪": ["strong", "gym", "fitness", "lift", "muscle", "workout"],
  "🏃": ["run", "marathon", "race", "sprint", "athlete", "jog"],
  "🥗": ["food", "salad", "vegan", "diet", "nutrition", "eat", "recipe", "health"],
  "😂": ["lol", "funny", "joke", "hilarious", "laugh"],
  "🥹": ["moved", "tearful", "proud", "emotional", "grateful"],
  "😭": ["cry", "sad", "tears", "sob", "devastated"],
  "😅": ["oops", "awkward", "relief", "close call", "nervous"],
  "🙏": ["please", "hope", "pray", "thanks", "wish"],
  "👀": ["watch", "look", "spotted", "rumor", "eyes on"],
  "💀": ["dead", "rip", "over", "brutal", "skull"],
  "🎮": ["game", "gaming", "gamer", "playstation", "xbox", "steam"],
  "🎬": ["film", "movie", "cinema", "director", "trailer", "oscar"],
  "📺": ["tv", "show", "series", "episode", "streaming", "netflix"],
  "🔬": ["research", "lab", "science", "microscope", "experiment"],
  "🧬": ["dna", "gene", "biology", "genome", "sequencing"],
  "💊": ["pill", "drug", "pharma", "fda", "clinical", "trial"],
  "🌱": ["climate", "green", "sustain", "plant", "carbon", "eco"],
  "⚙️": ["settings", "gear", "config", "infra", "mechanism"],
  "🔗": ["link", "chain", "bridge", "integration", "url"],
  "💸": ["money", "cash", "pay", "expensive", "burn rate", "funding"],
  "🎨": ["design", "art", "ui", "brand", "creative", "palette"],
  "📱": ["mobile", "iphone", "android", "app", "phone"],
  "🎉": ["party", "congrats", "celebration", "anniversary", "launch party"],
  "🍕": ["pizza", "lunch", "dinner", "food"],
  "☕": ["coffee", "cafe", "morning", "break"],
  "🌍": ["earth", "planet", "climate", "travel", "abroad"],
  "⭐": ["star", "rating", "favorite", "highlight", "top pick"],
  "🌙": ["night", "lunar", "moon", "overnight", "sleep"],
  "✈️": ["flight", "airline", "airport", "travel", "trip"],
  "🚗": ["car", "drive", "auto", "tesla", "vehicle"],
  "🔑": ["key", "password", "access", "unlock", "api key"],
  "🧩": ["puzzle", "piece", "modular", "integration", "plugin"],
  "📦": ["package", "ship", "release", "bundle", "box"],
  "🤝": ["deal", "partnership", "handshake", "agreement", "collab"],
  "💯": ["perfect", "hundred", "percent", "nailed it"],
  "🙌": ["raise", "celebrate", "community", "cheer"],
  "👏": ["clap", "bravo", "applause", "well done"],
  "🌈": ["pride", "diversity", "colorful", "spectrum"],
  "🔒": ["security", "lock", "encrypted", "privacy", "safe"],
  "📚": ["book", "read", "learn", "study", "library", "docs"],
  "🧪": ["test", "testing", "beta", "experiment", "qa"],
  "📌": ["pinned", "pin", "memo", "notice", "reminder"],
  "🎲": ["random", "dice", "chance", "game night", "luck"],
  "🏠": ["home", "house", "remote", "housing", "mortgage"],
  "🫶": ["love you", "heart hands", "community", "care"],
  "🥳": ["birthday", "celebrate", "party hat", "excited"],
  "😎": ["cool", "chill", "swagger", "sunglasses"],
  "🤯": ["mind blown", "shocking", "wow", "insane"],
  "🫡": ["salute", "respect", "acknowledged", "orders"],
};

function scoreEmojiForTitle(emoji: (typeof SUBMIT_EMOJI_CHOICES)[number], titleLower: string): number {
  let score = 0;
  const kws = EMOJI_TITLE_KEYWORDS[emoji];
  for (const kw of kws) {
    if (kw.length < 2) continue;
    if (titleLower.includes(kw)) score += 2;
  }
  return score;
}

/** Emojis that match title keywords (for a visible “suggested” strip in the picker). */
export function titleSuggestedEmojis(title: string): string[] {
  const t = title.toLowerCase().trim();
  if (!t) return [];
  const scored = [...SUBMIT_EMOJI_CHOICES].map((emoji, idx) => ({
    emoji,
    idx,
    score: scoreEmojiForTitle(emoji, t),
  }));
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, 12)
    .map((s) => s.emoji);
}

/** Quick-pick order: higher-scoring emojis first; stable tie-break by catalog order. */
export function orderedEmojiChoicesForTitle(title: string): readonly string[] {
  const t = title.toLowerCase();
  const base = [...SUBMIT_EMOJI_CHOICES];
  const scored = base.map((emoji, idx) => ({
    emoji,
    idx,
    score: scoreEmojiForTitle(emoji, t),
  }));
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.idx - b.idx;
  });
  return scored.map((s) => s.emoji);
}

export function displayItemEmoji(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_ITEM_EMOJI;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_ITEM_EMOJI;
  // Normalize gendered ZWJ sequences (e.g. 🏃‍♂️ / 🏃‍♀️) to their universal base pictograph (🏃)
  // so they never split into broken two-glyph sequences (🏃♂️) on Linux/headless font stacks.
  const normalized = trimmed.replace(/\u200D[\u2640\u2642]\uFE0F?/gu, "");
  if (isAllowedHeadlineEmoji(normalized)) return normalized;
  if (isAllowedHeadlineEmoji(trimmed)) return trimmed;
  return DEFAULT_ITEM_EMOJI;
}
