import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  emitPanoramaVideoMilestone,
  fetchVideoPlayback,
  type VideoPlaybackAdSlot,
  type VideoPlaybackManifest,
} from "../lib/panoramaMarket";

const MILESTONES = [
  { m: "q25", at: 0.25 },
  { m: "q50", at: 0.5 },
  { m: "q75", at: 0.75 },
  { m: "complete", at: 0.995 },
] as const;

type Phase = "loading" | "ad" | "content" | "done" | "error";

type Props = {
  videoId: string;
  publisherId?: string;
  placementId?: string;
};

export default function PanoramaCreatorVideo({
  videoId,
  publisherId = "pub_topnews_network",
  placementId = "demo-video-preroll-streamy",
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const adStartedAt = useRef(0);
  const fired = useRef<Set<string>>(new Set());
  const playedSlotIds = useRef<Set<string>>(new Set());
  const contentResumeAt = useRef(0);
  const correlationId = useMemo(
    () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `corr_${Date.now()}`),
    [],
  );

  const [manifest, setManifest] = useState<VideoPlaybackManifest | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [activeSlot, setActiveSlot] = useState<VideoPlaybackAdSlot | null>(null);
  const [adElapsedSec, setAdElapsedSec] = useState(0);

  const adPolicy = manifest?.adPolicy || {
    skipAfterSec: 5,
    maxAdDurationSec: 120,
    defaultMidrollAtPercent: 0.5,
  };

  const slotsByType = useMemo(() => {
    const slots = manifest?.adSlots || [];
    return {
      preroll: slots.filter((s) => s.slotType === "preroll"),
      midroll: slots.filter((s) => s.slotType === "midroll"),
      postroll: slots.filter((s) => s.slotType === "postroll"),
    };
  }, [manifest]);

  const startAd = useCallback((slot: VideoPlaybackAdSlot) => {
    fired.current.clear();
    adStartedAt.current = Date.now();
    setAdElapsedSec(0);
    setActiveSlot(slot);
    setPhase("ad");
  }, []);

  const startContent = useCallback((resumeAt = 0) => {
    contentResumeAt.current = resumeAt;
    setActiveSlot(null);
    setPhase("content");
    fired.current.clear();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const data = await fetchVideoPlayback(videoId);
      if (cancelled) return;
      if (!data) {
        setError("Playback unavailable");
        setPhase("error");
        return;
      }
      setManifest(data);
      const preroll = data.adSlots.find((s) => s.slotType === "preroll");
      if (preroll) startAd(preroll);
      else startContent(0);
    })();
    return () => {
      cancelled = true;
    };
  }, [videoId, startAd, startContent]);

  const emitMilestone = useCallback(
    async (slot: VideoPlaybackAdSlot, milestone: string, ctx: Record<string, unknown>) => {
      if (!manifest) return;
      const key = `${slot.slotId}:${milestone}`;
      if (fired.current.has(key)) return;
      const result = await emitPanoramaVideoMilestone({
        placementId: slot.placementId || placementId,
        publisherId: manifest.creatorId || publisherId,
        campaignId: slot.campaignId || "",
        creativeId: slot.creativeId,
        videoId: manifest.videoId,
        slotId: slot.slotId,
        slotType: slot.slotType,
        milestone,
        correlationId,
        context: ctx,
      });
      if (result.ok) fired.current.add(key);
    },
    [manifest, placementId, publisherId, correlationId],
  );

  const finishAd = useCallback(() => {
    if (!activeSlot) return;
    playedSlotIds.current.add(activeSlot.slotId);
    if (activeSlot.slotType === "preroll" || activeSlot.slotType === "midroll") {
      startContent(contentResumeAt.current);
    } else {
      setPhase("done");
      setActiveSlot(null);
    }
  }, [activeSlot, startContent]);

  const onAdTime = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !activeSlot || phase !== "ad") return;
    const elapsed = (Date.now() - adStartedAt.current) / 1000;
    setAdElapsedSec(elapsed);
    if (adPolicy.maxAdDurationSec > 0 && elapsed >= adPolicy.maxAdDurationSec) {
      finishAd();
      return;
    }
    if (!v.duration || !Number.isFinite(v.duration)) return;
    const p = v.currentTime / v.duration;
    for (const { m, at } of MILESTONES) {
      if (p >= at) await emitMilestone(activeSlot, m, { currentTime: v.currentTime, duration: v.duration });
    }
  }, [activeSlot, phase, adPolicy.maxAdDurationSec, emitMilestone, finishAd]);

  const onContentTime = useCallback(() => {
    const v = videoRef.current;
    if (!v || phase !== "content" || !manifest || !v.duration) return;
    const progress = v.currentTime / v.duration;
    for (const slot of slotsByType.midroll) {
      if (playedSlotIds.current.has(slot.slotId)) continue;
      const at = slot.midrollAtPercent ?? adPolicy.defaultMidrollAtPercent ?? 0.5;
      if (progress >= at) {
        contentResumeAt.current = v.currentTime;
        v.pause();
        startAd(slot);
        break;
      }
    }
  }, [phase, manifest, slotsByType.midroll, adPolicy.defaultMidrollAtPercent, startAd]);

  const onVideoEnded = useCallback(() => {
    if (phase === "ad") {
      finishAd();
      return;
    }
    if (phase === "content") {
      const postroll = slotsByType.postroll.find((s) => !playedSlotIds.current.has(s.slotId));
      if (postroll) startAd(postroll);
      else setPhase("done");
    }
  }, [phase, finishAd, slotsByType.postroll, startAd]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || phase !== "content") return;
    if (contentResumeAt.current > 0) {
      v.currentTime = contentResumeAt.current;
      contentResumeAt.current = 0;
    }
    void v.play().catch(() => undefined);
  }, [phase, activeSlot?.slotId]);

  if (phase === "loading") {
    return (
      <div style={{ padding: 12, fontSize: 12, color: "#666" }}>Loading creator video…</div>
    );
  }

  if (phase === "error" || !manifest) {
    if (error) {
      return (
        <div style={{ padding: 12, fontSize: 12, color: "#c00" }}>{error}</div>
      );
    }
    return null;
  }

  if (phase === "done") {
    return null;
  }

  const isAd = phase === "ad" && activeSlot;
  const sources = isAd && activeSlot.creative.sources?.length ? activeSlot.creative.sources : manifest.sources;
  const canSkip = isAd && adElapsedSec >= adPolicy.skipAfterSec;

  return (
    <div
      style={{
        margin: "12px 0 16px 59px",
        maxWidth: 640,
        border: "1px solid #ddd",
        borderRadius: 8,
        overflow: "hidden",
        background: "#111",
      }}
    >
      <div style={{ padding: "4px 8px", fontSize: 10, color: "#ccc", background: "#222" }}>
        {isAd ? `Ad · ${activeSlot.creative.title || activeSlot.slotType}` : manifest.title}
        {canSkip ? (
          <button
            type="button"
            onClick={finishAd}
            style={{ float: "right", fontSize: 10, cursor: "pointer" }}
          >
            Skip ad
          </button>
        ) : null}
      </div>
      <video
        key={`${phase}-${activeSlot?.slotId || "content"}`}
        ref={videoRef}
        style={{ width: "100%", display: "block", background: "#000" }}
        controls
        autoPlay
        muted={Boolean(isAd)}
        playsInline
        onTimeUpdate={() => {
          if (phase === "ad") void onAdTime();
          if (phase === "content") onContentTime();
        }}
        onEnded={onVideoEnded}
      >
        {sources.map((s) => (
          <source key={s.src} src={s.src} type={s.type} />
        ))}
      </video>
    </div>
  );
}

export const TOPNEWS_CREATOR_VIDEO_PUBLISHER = "pub_topnews_network";
