export type PanoramaDisplayDecision = {
  decisionId: string;
  campaignId: string;
  creativeId: string;
  lineItemId?: string;
  adType?: "static" | "video" | "dynamic" | string;
  creative?: {
    assetUrl?: string;
    clickUrl?: string;
    title?: string;
  };
};

export const PANORAMA_INGEST_SCHEMA_VERSION = 1;

export function getPanoramaMarketApi(): string {
  const raw =
    import.meta.env.VITE_PANORAMA_MARKET_API ||
    import.meta.env.NEXT_PUBLIC_PANORAMA_MARKET_API ||
    "";
  return String(raw).trim().replace(/\/$/, "");
}

function hasControlChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function sanitizePanoramaMediaUrl(raw: string | undefined | null): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || hasControlChars(trimmed)) return "";
  if (/^\/(?![/\\])/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.toString();
  } catch {
    /* invalid URL */
  }
  return "";
}

export function resolvePanoramaAssetUrl(assetUrl: string): string {
  if (typeof assetUrl !== "string") return "";
  const trimmed = assetUrl.trim();
  if (!trimmed || hasControlChars(trimmed)) return "";
  if (/^https:\/\//i.test(trimmed)) return sanitizePanoramaMediaUrl(trimmed);
  if (
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("\\")
  ) {
    return "";
  }
  const base = String(
    import.meta.env.VITE_PANORAMA_ASSET_ORIGIN ||
      import.meta.env.NEXT_PUBLIC_PANORAMA_ASSET_ORIGIN ||
      "",
  )
    .trim()
    .replace(/\/$/, "");
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (!/^\/(?![/\\])/.test(path)) return "";
  return base ? sanitizePanoramaMediaUrl(`${base}${path}`) : path;
}

export async function fetchPanoramaDisplayAd(args: {
  placementId: string;
  publisherId: string;
  adType?: "static" | "video" | "dynamic";
}): Promise<PanoramaDisplayDecision | null> {
  const base = getPanoramaMarketApi();
  if (!base) return null;
  const params = new URLSearchParams({
    placementId: args.placementId,
    publisherId: args.publisherId,
  });
  if (args.adType) params.set("adType", args.adType);
  const key =
    import.meta.env.VITE_PANORAMA_DISPLAY_ADS_KEY ||
    import.meta.env.NEXT_PUBLIC_PANORAMA_DISPLAY_ADS_KEY;
  const headers: Record<string, string> = {};
  if (key) headers["X-Panorama-Display-Key"] = key;

  try {
    const res = await fetch(`${base}/v1/display/ads?${params.toString()}`, { headers });
    if (res.status === 204 || !res.ok) return null;
    const json = (await res.json()) as { data?: PanoramaDisplayDecision };
    return json?.data?.creative?.assetUrl ? json.data : null;
  } catch {
    return null;
  }
}

function stableStringify(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  const acc: Record<string, unknown> = {};
  for (const k of keys) acc[k] = obj[k];
  return JSON.stringify(acc);
}

async function mockPublisherSignatureHex(canonical: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`panorama:mock-sig:v1:${canonical}`));
  const h = Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `0x${(h + h).slice(0, 128)}`;
}

export type EmitPanoramaImpressionArgs = {
  placementId: string;
  publisherId: string;
  campaignId: string;
  creativeId: string;
  decisionId: string;
  adType?: "static" | "video" | "dynamic";
  correlationId?: string;
  viewerKey?: string;
  context?: Record<string, unknown>;
};

export async function emitPanoramaImpression(
  args: EmitPanoramaImpressionArgs,
): Promise<{ ok: boolean; status: number }> {
  const base = getPanoramaMarketApi();
  if (!base) return { ok: false, status: 0 };

  const adType = args.adType || "static";
  const correlationId = args.correlationId || args.decisionId || crypto.randomUUID();
  const eventId = `evt_topnews_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const surface = adType === "video" ? "video" : "display";
  const payload: Record<string, unknown> = {
    eventId,
    placementId: args.placementId,
    campaignId: args.campaignId,
    creativeId: args.creativeId,
    decisionId: args.decisionId,
    schemaVersion: PANORAMA_INGEST_SCHEMA_VERSION,
    adType,
    correlationId,
    publisherId: args.publisherId,
    surface,
    ctx: {
      source: "topnews-film-reel",
      ...(args.context || {}),
    },
    ...(args.viewerKey ? { viewerKey: args.viewerKey } : {}),
  };
  const canonical = stableStringify(payload);
  const signature = await mockPublisherSignatureHex(canonical);

  try {
    const res = await fetch(`${base}/ingest/impression`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-ecosystem-correlation-id": correlationId,
      },
      body: JSON.stringify({ ...payload, signature }),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export type VideoPlaybackAdSlot = {
  slotId: string;
  slotType: string;
  midrollAtPercent?: number | null;
  campaignId: string | null;
  creativeId: string;
  placementId: string | null;
  creative: {
    title?: string;
    poster?: string;
    sources?: { src: string; type: string }[];
  };
};

export type VideoPlaybackManifest = {
  videoId: string;
  creatorId: string;
  title: string;
  poster?: string | null;
  sources: { src: string; type: string }[];
  placementId?: string | null;
  adPolicy?: {
    skipAfterSec: number;
    maxAdDurationSec: number;
    defaultMidrollAtPercent: number;
  };
  adSlots: VideoPlaybackAdSlot[];
};

export async function fetchVideoPlayback(videoId: string): Promise<VideoPlaybackManifest | null> {
  const base = getPanoramaMarketApi();
  if (!base || !videoId) return null;
  try {
    const res = await fetch(`${base}/v1/creator-videos/${encodeURIComponent(videoId)}/playback`);
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: VideoPlaybackManifest };
    return json?.data?.sources?.length ? json.data : null;
  } catch {
    return null;
  }
}

export type EmitVideoMilestoneArgs = {
  placementId: string;
  publisherId: string;
  campaignId: string;
  creativeId: string;
  videoId: string;
  slotId: string;
  slotType: string;
  milestone: string;
  correlationId?: string;
  viewerKey?: string;
  context?: Record<string, unknown>;
};

export async function emitPanoramaVideoMilestone(
  args: EmitVideoMilestoneArgs,
): Promise<{ ok: boolean; status: number }> {
  return emitPanoramaImpression({
    placementId: args.placementId,
    publisherId: args.publisherId,
    campaignId: args.campaignId,
    creativeId: args.creativeId,
    decisionId: args.correlationId || args.slotId,
    adType: "video",
    correlationId: args.correlationId,
    viewerKey: args.viewerKey,
    context: {
      source: "topnews-creator-video",
      milestone: args.milestone,
      creatorVideoId: args.videoId,
      slotId: args.slotId,
      slotType: args.slotType,
      ...(args.context || {}),
    },
  });
}

export function getPanoramaCreatorVideoId(): string {
  return String(import.meta.env.VITE_PANORAMA_CREATOR_VIDEO_ID || "").trim();
}
