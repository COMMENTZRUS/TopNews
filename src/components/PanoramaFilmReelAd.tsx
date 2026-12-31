import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** High-resolution denoised 1344×600 WebP ad-reel slots for crisp Retina/desktop artwork. */
import adReelSword from "../assets/commentmemes/ad-reel/ad-sword.webp";
import adReelBoat from "../assets/commentmemes/ad-reel/ad-boat.webp";
import adReelArmy from "../assets/commentmemes/ad-reel/ad-army.webp";
import adReelReporter from "../assets/commentmemes/ad-reel/ad-reporter.webp";

const FILM_BRIGHTNESS = 0.7;
const SPROCKET_INSET_PX = 2;
const SPROCKET_H_PX = 7;
const SPROCKET_SQUARE_PX = 5;
const SPROCKET_PATTERN_PERIOD_PX = 13;
const sprocketHoleGradient = `repeating-linear-gradient(90deg, rgba(255,255,255,0.5) 0px, rgba(255,255,255,0.5) ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_PATTERN_PERIOD_PX}px)`;
const sprocketHoleGradientVertical = `repeating-linear-gradient(180deg, rgba(255,255,255,0.5) 0px, rgba(255,255,255,0.5) ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_PATTERN_PERIOD_PX}px)`;
const FILM_Z = 200;

const PSYOP_ANIME_HREF = "https://psyopanime.ai";
const PSYOP_ANIME_CAMPAIGN_ID = "cmp_adv_0e7fbb9d-b";
const DEFAULT_REEL_HEIGHT_PX = 198;

const PANORAMA_API_URL = (
  import.meta.env.VITE_PANORAMA_MARKET_API || "https://panorama-market-api-production.up.railway.app"
).replace(/\/$/, "");
const PANORAMA_ASSET_ORIGIN = "https://panoramaprotocol.com";
const TOPNEWS_REEL_PUBLISHER_ID = (
  import.meta.env.VITE_PANORAMA_PUBLISHER_ID || "pub_topnews-network_102437"
).trim();
const TOPNEWS_REEL_PLACEMENT_ID = (
  import.meta.env.VITE_PANORAMA_REEL_PLACEMENT_ID || "pub_topnews-network_102437-1200x198-2da7"
).trim();

type FilmReelStyle = "horizontal" | "vertical" | "none";

type PanoramaDecision = {
  decisionId?: string;
  decisionToken?: string;
  campaignId?: string;
  creativeId?: string;
  creative?: {
    clickUrl?: string;
    assetUrl?: string;
    title?: string;
    width?: number;
    height?: number;
  };
  placement?: {
    id?: string;
    width?: number;
    height?: number;
    filmReel?: string;
    floorOverride?: number;
    lifecycleStatus?: string;
  } | null;
};

type DecisionFetchResult =
  | { status: "active"; decision: PanoramaDecision }
  | { status: "paused" }
  | { status: "error" };

function normalizeFilmReelStyle(raw: unknown): FilmReelStyle {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "none" || s === "vertical" || s === "horizontal") return s;
  return "horizontal";
}

function sanitizeHttpsHref(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:") return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function resolveLiveBannerUrl(decision: PanoramaDecision): string | null {
  if (!decision.campaignId || decision.campaignId === PSYOP_ANIME_CAMPAIGN_ID) return null;
  const raw = typeof decision.creative?.assetUrl === "string" ? decision.creative.assetUrl.trim() : "";
  if (!raw || raw === "/demo/adexample.png") return null;
  if (/^https:\/\//i.test(raw)) return sanitizeHttpsHref(raw);
  if (raw.startsWith("/v1/")) return sanitizeHttpsHref(`${PANORAMA_API_URL}${raw}`);
  if (raw.startsWith("/")) return sanitizeHttpsHref(`${PANORAMA_ASSET_ORIGIN}${raw}`);
  return null;
}

function makePanoramaId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function requestPanoramaDecision(signal?: AbortSignal): Promise<DecisionFetchResult> {
  try {
    const qs = new URLSearchParams({
      placementId: TOPNEWS_REEL_PLACEMENT_ID,
      publisherId: TOPNEWS_REEL_PUBLISHER_ID,
    });
    const res = await fetch(`${PANORAMA_API_URL}/v1/display/ads?${qs.toString()}`, {
      method: "GET",
      signal,
    });
    if (res.status === 204) return { status: "paused" };
    if (!res.ok) return { status: "error" };
    const json = (await res.json()) as { data?: PanoramaDecision };
    if (!json?.data?.campaignId || !json.data.decisionToken) return { status: "error" };
    return { status: "active", decision: json.data };
  } catch {
    return { status: "error" };
  }
}

type FilmSlot = {
  href: string;
  src: string;
  alt: string;
  caption?: string;
  imgClassName?: string;
};

const FILM_STRIP_SLOTS: readonly {
  src: string;
  alt: string;
  caption?: string;
  imgClassName?: string;
}[] = [
  {
    src: adReelSword,
    alt: "PsyopAnime sponsored creative",
  },
  {
    src: adReelBoat,
    alt: "PsyopAnime — At the end of the twenty-second century,",
    caption: "At the end of the twenty-second century,",
    imgClassName: "panorama-film-img--top",
  },
  {
    src: adReelReporter,
    alt: "PsyopAnime — Some say there are cannons as large as a full moon..",
    caption: "Some say there are cannons as large as a full moon..",
    imgClassName: "panorama-film-img--top",
  },
  {
    src: adReelArmy,
    alt: "PsyopAnime — More details are emerging",
    caption: "More details are emerging",
    imgClassName: "panorama-film-img--top",
  },
];

function SideImageAd({
  href,
  src,
  alt,
  caption,
  imgClassName,
  onClick,
}: {
  href: string;
  src: string;
  alt: string;
  caption?: string;
  imgClassName?: string;
  onClick?: () => void;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener sponsored"
      onClick={onClick}
      style={{
        position: "relative",
        display: "block",
        borderRadius: "2px",
        overflow: "hidden",
        border: "none",
        boxSizing: "border-box",
        pointerEvents: "auto",
      }}
    >
      <img
        className={imgClassName ? `panorama-film-img ${imgClassName}` : "panorama-film-img"}
        src={src}
        alt={alt}
        width={1344}
        height={600}
        loading="lazy"
        decoding="async"
      />
      {caption ? (
        <span
          className="panorama-film-caption"
          data-caption={caption}
          aria-hidden="true"
        />
      ) : null}
    </a>
  );
}

const filmStripBackground =
  "linear-gradient(180deg, #2a2357 0%, #6c5bb8 12%, #241b4c 26%, #241b4c 74%, #6c5bb8 88%, #2a2357 100%)";

const filmStripInsetShadow = "inset 0 1px 0 rgba(255,255,255,0.26), inset 0 -1px 0 rgba(0,0,0,0.42)";

function isMobileCarouselViewport(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(max-width: 640px)").matches;
}

const FilmReelBody = memo(function FilmReelBody({
  slots,
  filmReelStyle,
  customBanner,
  customHeightPx,
  onSlideClick,
  onBannerError,
}: {
  slots: FilmSlot[];
  filmReelStyle: FilmReelStyle;
  customBanner: { src: string; href: string; alt: string } | null;
  customHeightPx: number | null;
  onSlideClick: (slideIndex: number, href: string) => void;
  onBannerError: () => void;
}) {
  const [activeSlide, setActiveSlide] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const pointerStartX = useRef<number | null>(null);
  const pointerStartY = useRef<number | null>(null);
  const activePointerId = useRef<number | null>(null);
  const didSwipeRef = useRef(false);
  const swipeResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (swipeResetTimerRef.current !== null) {
        window.clearTimeout(swipeResetTimerRef.current);
      }
    };
  }, []);

  const markSwiped = useCallback(() => {
    didSwipeRef.current = true;
    if (swipeResetTimerRef.current !== null) {
      window.clearTimeout(swipeResetTimerRef.current);
    }
    swipeResetTimerRef.current = window.setTimeout(() => {
      didSwipeRef.current = false;
      swipeResetTimerRef.current = null;
    }, 400);
  }, []);

  const goToSlide = useCallback(
    (index: number) => {
      const clamped = ((index % slots.length) + slots.length) % slots.length;
      setActiveSlide(clamped);
    },
    [slots.length],
  );

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    if (!isMobileCarouselViewport()) return;
    const t = e.touches[0];
    if (!t) return;
    if (swipeResetTimerRef.current !== null) {
      window.clearTimeout(swipeResetTimerRef.current);
      swipeResetTimerRef.current = null;
    }
    didSwipeRef.current = false;
    touchStartX.current = t.clientX;
    touchStartY.current = t.clientY;
  }, []);

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (!isMobileCarouselViewport()) return;
      if (touchStartX.current === null || touchStartY.current === null) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - touchStartX.current;
      const dy = t.clientY - touchStartY.current;
      if (Math.abs(dx) >= 12 && Math.abs(dx) > Math.abs(dy)) {
        markSwiped();
      }
    },
    [markSwiped],
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (!isMobileCarouselViewport()) return;
      if (touchStartX.current === null || touchStartY.current === null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - touchStartX.current;
      const dy = t.clientY - touchStartY.current;
      touchStartX.current = null;
      touchStartY.current = null;
      if (Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy)) {
        markSwiped();
        goToSlide(activeSlide + (dx < 0 ? 1 : -1));
      }
    },
    [activeSlide, goToSlide, markSwiped],
  );

  const handleTouchCancel = useCallback(() => {
    touchStartX.current = null;
    touchStartY.current = null;
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobileCarouselViewport() || e.pointerType === "touch") return;
    if (swipeResetTimerRef.current !== null) {
      window.clearTimeout(swipeResetTimerRef.current);
      swipeResetTimerRef.current = null;
    }
    didSwipeRef.current = false;
    activePointerId.current = e.pointerId;
    pointerStartX.current = e.clientX;
    pointerStartY.current = e.clientY;
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (
        !isMobileCarouselViewport() ||
        e.pointerType === "touch" ||
        activePointerId.current !== e.pointerId ||
        pointerStartX.current === null ||
        pointerStartY.current === null
      ) {
        return;
      }
      const dx = e.clientX - pointerStartX.current;
      const dy = e.clientY - pointerStartY.current;
      if (Math.abs(dx) >= 12 && Math.abs(dx) > Math.abs(dy)) {
        markSwiped();
      }
    },
    [markSwiped],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (
        !isMobileCarouselViewport() ||
        e.pointerType === "touch" ||
        activePointerId.current !== e.pointerId ||
        pointerStartX.current === null ||
        pointerStartY.current === null
      ) {
        return;
      }
      const dx = e.clientX - pointerStartX.current;
      const dy = e.clientY - pointerStartY.current;
      activePointerId.current = null;
      pointerStartX.current = null;
      pointerStartY.current = null;
      if (Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy)) {
        markSwiped();
        goToSlide(activeSlide + (dx < 0 ? 1 : -1));
      }
    },
    [activeSlide, goToSlide, markSwiped],
  );

  const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    pointerStartX.current = null;
    pointerStartY.current = null;
  }, []);

  const handleViewportClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (!isMobileCarouselViewport() || !didSwipeRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    didSwipeRef.current = false;
    if (swipeResetTimerRef.current !== null) {
      window.clearTimeout(swipeResetTimerRef.current);
      swipeResetTimerRef.current = null;
    }
  }, []);

  return (
    <div
      className="panorama-film-strip"
      data-panorama-frame={filmReelStyle}
      style={
        {
          position: "relative",
          overflow: "hidden",
          boxSizing: "border-box",
          pointerEvents: "none",
          ...(customHeightPx
            ? {
                height: `${customHeightPx}px`,
                minHeight: `${customHeightPx}px`,
                "--panorama-custom-h": `${customHeightPx}px`,
              }
            : {}),
          ...(filmReelStyle === "vertical" ? { paddingLeft: "14px", paddingRight: "14px" } : {}),
          ...(filmReelStyle === "none" ? { paddingTop: "6px", paddingBottom: "6px" } : {}),
        } as React.CSSProperties
      }
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
          filter: filmReelStyle === "none" ? undefined : `brightness(${FILM_BRIGHTNESS})`,
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: filmReelStyle === "none" ? "#160d34" : filmStripBackground,
            boxShadow: filmStripInsetShadow,
          }}
        />
        {filmReelStyle === "horizontal" ? (
          <>
            <span
              style={{
                position: "absolute",
                left: 0,
                top: `${SPROCKET_INSET_PX}px`,
                width: "100%",
                height: `${SPROCKET_H_PX}px`,
                zIndex: 1,
                opacity: 0.9,
                backgroundImage: sprocketHoleGradient,
              }}
            />
            <span
              style={{
                position: "absolute",
                left: 0,
                bottom: `${SPROCKET_INSET_PX}px`,
                width: "100%",
                height: `${SPROCKET_H_PX}px`,
                zIndex: 1,
                opacity: 0.9,
                backgroundImage: sprocketHoleGradient,
              }}
            />
          </>
        ) : filmReelStyle === "vertical" ? (
          <>
            <span
              style={{
                position: "absolute",
                top: 0,
                left: `${SPROCKET_INSET_PX}px`,
                width: `${SPROCKET_H_PX}px`,
                height: "100%",
                zIndex: 1,
                opacity: 0.9,
                backgroundImage: sprocketHoleGradientVertical,
              }}
            />
            <span
              style={{
                position: "absolute",
                top: 0,
                right: `${SPROCKET_INSET_PX}px`,
                width: `${SPROCKET_H_PX}px`,
                height: "100%",
                zIndex: 1,
                opacity: 0.9,
                backgroundImage: sprocketHoleGradientVertical,
              }}
            />
          </>
        ) : null}
      </div>

      {customBanner ? (
        <div
          style={{
            position: "relative",
            zIndex: 1,
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "4px 12px",
            boxSizing: "border-box",
          }}
        >
          <a
            href={customBanner.href}
            target="_blank"
            rel="noreferrer noopener sponsored"
            onClick={() => onSlideClick(0, customBanner.href)}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              maxWidth: "1200px",
              width: "100%",
              height: "100%",
              pointerEvents: "auto",
            }}
          >
            <img
              src={customBanner.src}
              alt={customBanner.alt}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={onBannerError}
              style={{
                maxWidth: "100%",
                maxHeight: "100%",
                width: "auto",
                height: "100%",
                objectFit: "contain",
                display: "block",
                borderRadius: "4px",
              }}
            />
          </a>
        </div>
      ) : (
        <>
          {/* Desktop (>640px): 4-across film strip. Mobile (<=640px): 1-up swipeable carousel. */}
          <div
            className="panorama-film-viewport"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onClickCapture={handleViewportClickCapture}
          >
            <div
              className="panorama-film-track"
              style={
                {
                  position: "relative",
                  zIndex: 1,
                  minWidth: 0,
                  pointerEvents: "none",
                  "--panorama-slide-index": activeSlide,
                } as React.CSSProperties
              }
            >
              {slots.map((slot, i) => (
                <div key={`${i}-${slot.src}`} className="panorama-film-slide">
                  <SideImageAd
                    href={slot.href}
                    src={slot.src}
                    alt={slot.alt}
                    caption={slot.caption}
                    imgClassName={slot.imgClassName}
                    onClick={() => onSlideClick(i, slot.href)}
                  />
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="panorama-carousel-btn panorama-carousel-btn--prev"
            aria-label="Previous ad slide"
            onClick={() => goToSlide(activeSlide - 1)}
          >
            ‹
          </button>
          <button
            type="button"
            className="panorama-carousel-btn panorama-carousel-btn--next"
            aria-label="Next ad slide"
            onClick={() => goToSlide(activeSlide + 1)}
          >
            ›
          </button>
        </>
      )}
    </div>
  );
});

export type PanoramaFilmReelAdProps = {
  categoryKey?: string;
  slotIndex?: number;
};

/**
 * Reserves height in the feed table and portals the full-bleed film strip to `document.body`
 * with `position: absolute` (zero `transform: translate3d`) so Chrome renders crisp native
 * Lanczos image scaling and subpixel-antialiased text instead of a GPU-mipmapped compositor layer.
 */
export default function PanoramaFilmReelAd({
  categoryKey = "topnews",
  slotIndex = 1,
}: PanoramaFilmReelAdProps) {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const rafId = useRef(0);

  const correlationIdRef = useRef<string>(makePanoramaId("corr_tn"));
  const decisionRef = useRef<PanoramaDecision | null>(null);
  const pendingDecisionRef = useRef<Promise<PanoramaDecision | null> | null>(null);
  const clickInFlightRef = useRef(false);
  const unmountAbortRef = useRef<AbortController | null>(null);
  const impressionSentRef = useRef(false);
  const [liveHref, setLiveHref] = useState<string>(PSYOP_ANIME_HREF);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [filmReelStyle, setFilmReelStyle] = useState<FilmReelStyle>("horizontal");
  const [customHeightPx, setCustomHeightPx] = useState<number | null>(null);
  const [customBanner, setCustomBanner] = useState<{ src: string; href: string; alt: string } | null>(null);

  const refreshDecision = useCallback((signal?: AbortSignal) => {
    const effectiveSignal = signal ?? unmountAbortRef.current?.signal;
    const p = requestPanoramaDecision(effectiveSignal).then((result) => {
      if (effectiveSignal?.aborted) return null;
      if (result.status === "paused") {
        decisionRef.current = null;
        setIsPaused(true);
        return null;
      }
      if (result.status === "active") {
        const decision = result.decision;
        decisionRef.current = decision;
        setIsPaused(false);
        const safeHref = sanitizeHttpsHref(decision.creative?.clickUrl) || PSYOP_ANIME_HREF;
        setLiveHref(safeHref);
        setFilmReelStyle(normalizeFilmReelStyle(decision.placement?.filmReel));
        const h = Number(decision.placement?.height || 0);
        if (Number.isFinite(h) && h > 0 && h !== DEFAULT_REEL_HEIGHT_PX) {
          setCustomHeightPx(Math.max(90, Math.min(420, Math.round(h))));
        } else {
          setCustomHeightPx(null);
        }
        const liveImg = resolveLiveBannerUrl(decision);
        if (liveImg) {
          setCustomBanner({
            src: liveImg,
            href: safeHref,
            alt: decision.creative?.title || "Sponsored Advertisement",
          });
        } else {
          setCustomBanner(null);
        }
        return decision;
      }
      return null;
    });
    pendingDecisionRef.current = p;
    return p;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    unmountAbortRef.current = controller;
    void refreshDecision(controller.signal);
    return () => {
      controller.abort();
      if (unmountAbortRef.current === controller) {
        unmountAbortRef.current = null;
      }
    };
  }, [refreshDecision]);

  useEffect(() => {
    if (isPaused) return;
    const el = sizerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let dwellTimer: number | null = null;
    let cancelled = false;

    const emitImpression = async (): Promise<boolean> => {
      if (impressionSentRef.current || cancelled) return false;
      impressionSentRef.current = true;
      const decision =
        decisionRef.current ||
        (pendingDecisionRef.current ? await pendingDecisionRef.current : null);
      if (cancelled || !decision?.campaignId || !decision.decisionToken) {
        impressionSentRef.current = false;
        return false;
      }
      io.disconnect();
      const rect = sizerRef.current?.getBoundingClientRect();
      try {
        await fetch(`${PANORAMA_API_URL}/ingest/impression`, {
          method: "POST",
          keepalive: true,
          headers: {
            "Content-Type": "application/json",
            "x-ecosystem-correlation-id": correlationIdRef.current,
          },
          body: JSON.stringify({
            eventId: makePanoramaId("evt_tn_imp"),
            placementId: TOPNEWS_REEL_PLACEMENT_ID,
            campaignId: decision.campaignId,
            publisherId: TOPNEWS_REEL_PUBLISHER_ID,
            correlationId: correlationIdRef.current,
            decisionId: decision.decisionId,
            decisionToken: decision.decisionToken,
            creativeId: decision.creativeId,
            surface: "display",
            ctx: {
              source: "topnews-film-reel",
              categoryKey,
              slotIndex,
              viewabilityThreshold: 0.45,
              dwellMs: 750,
              pagePath: typeof window !== "undefined" ? window.location.pathname : "",
              box: rect
                ? { w: Math.round(rect.width), h: Math.round(rect.height), top: Math.round(rect.top) }
                : null,
            },
          }),
        });
      } catch {
        /* non-blocking telemetry */
      }
      return true;
    };

    const io = new IntersectionObserver(
      (entries) => {
        if (impressionSentRef.current) return;
        const hit = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.45);
        if (hit) {
          if (dwellTimer === null) {
            dwellTimer = window.setTimeout(() => {
              dwellTimer = null;
              void emitImpression();
            }, 750);
          }
        } else if (dwellTimer !== null) {
          window.clearTimeout(dwellTimer);
          dwellTimer = null;
        }
      },
      { threshold: [0, 0.45, 0.99] },
    );

    io.observe(el);
    return () => {
      cancelled = true;
      if (dwellTimer !== null) window.clearTimeout(dwellTimer);
      io.disconnect();
    };
  }, [categoryKey, slotIndex, isPaused]);

  const handleSlideClick = useCallback(
    (slideIndex: number, href: string) => {
      if (clickInFlightRef.current) return;
      clickInFlightRef.current = true;
      // Consume any ready decision synchronously so rapid double-clicks never share one decisionToken.
      const readyDecision = decisionRef.current;
      if (readyDecision) {
        decisionRef.current = null;
      }
      const pendingPromise = readyDecision ? null : pendingDecisionRef.current;
      if (pendingPromise) {
        pendingDecisionRef.current = null;
      }
      void (async () => {
        try {
          const decision = readyDecision ?? (pendingPromise ? await pendingPromise : null);
          if (!decision?.campaignId || !decision.decisionToken) return;
          const usedToken = decision.decisionToken;
          if (decisionRef.current?.decisionToken === usedToken) {
            decisionRef.current = null;
          }
          if (!unmountAbortRef.current?.signal.aborted) {
            void refreshDecision(unmountAbortRef.current?.signal);
          }
          await fetch(`${PANORAMA_API_URL}/ingest/click`, {
            method: "POST",
            keepalive: true,
            headers: {
              "Content-Type": "application/json",
              "x-ecosystem-correlation-id": correlationIdRef.current,
            },
            body: JSON.stringify({
              eventId: makePanoramaId("evt_tn_clk"),
              placementId: TOPNEWS_REEL_PLACEMENT_ID,
              campaignId: decision.campaignId,
              publisherId: TOPNEWS_REEL_PUBLISHER_ID,
              correlationId: correlationIdRef.current,
              decisionId: decision.decisionId,
              decisionToken: usedToken,
              creativeId: decision.creativeId,
              clickUrl: href,
              surface: "display",
              ctx: {
                source: "topnews-film-reel",
                categoryKey,
                slotIndex,
                slideIndex,
                pagePath: typeof window !== "undefined" ? window.location.pathname : "",
              },
            }),
          });
        } catch {
          /* non-blocking telemetry */
        } finally {
          clickInFlightRef.current = false;
        }
      })();
    },
    [categoryKey, refreshDecision, slotIndex],
  );

  const slots = useMemo<FilmSlot[]>(
    () =>
      FILM_STRIP_SLOTS.map((slot) => ({
        href: liveHref,
        src: slot.src,
        alt: slot.alt,
        caption: slot.caption,
        imgClassName: slot.imgClassName,
      })),
    [liveHref],
  );

  const syncPosition = useCallback(() => {
    const sizer = sizerRef.current;
    const portal = portalRef.current;
    if (!sizer || !portal) return;
    const rect = sizer.getBoundingClientRect();
    const offsetParent = portal.offsetParent as HTMLElement | null;
    const parentTop = offsetParent ? offsetParent.getBoundingClientRect().top : -window.scrollY;
    const dpr = window.devicePixelRatio || 1;
    const snappedTop = Math.round((rect.top - parentTop) * dpr) / dpr;
    portal.style.top = `${snappedTop}px`;
    portal.style.visibility = "visible";
  }, []);

  const scheduleSync = useCallback(() => {
    if (rafId.current) return;
    rafId.current = requestAnimationFrame(() => {
      rafId.current = 0;
      syncPosition();
    });
  }, [syncPosition]);

  useLayoutEffect(() => {
    if (isPaused) return;
    const el = sizerRef.current;
    if (!el) return;
    syncPosition();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => scheduleSync()) : null;
    ro?.observe(el);
    if (document.body) ro?.observe(document.body);
    const observeRoot = el.closest("tbody") ?? el.closest("table") ?? document.body;
    const mo =
      typeof MutationObserver !== "undefined" && observeRoot
        ? new MutationObserver((records) => {
            const portal = portalRef.current;
            const hasExternalMutation = records.some(
              (r) => !portal || (r.target !== portal && !portal.contains(r.target)),
            );
            if (hasExternalMutation) scheduleSync();
          })
        : null;
    if (mo && observeRoot) {
      mo.observe(observeRoot, { childList: true, subtree: true });
    }
    window.addEventListener("resize", scheduleSync, { passive: true });
    window.addEventListener("scroll", scheduleSync, { passive: true });
    // Catch late layout shifts after initial feed rows or web fonts finish settling.
    const t1 = window.setTimeout(scheduleSync, 150);
    const t2 = window.setTimeout(scheduleSync, 600);
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener("resize", scheduleSync);
      window.removeEventListener("scroll", scheduleSync);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (rafId.current) cancelAnimationFrame(rafId.current);
      rafId.current = 0;
    };
  }, [isPaused, customHeightPx, scheduleSync, syncPosition]);

  const handleBannerError = useCallback(() => {
    setCustomBanner(null);
  }, []);

  if (isPaused) {
    return null;
  }

  return (
    <>
      <div
        ref={sizerRef}
        className="panorama-film-sizer"
        aria-hidden
        style={
          {
            margin: 0,
            padding: 0,
            lineHeight: 0,
            fontSize: 0,
            boxSizing: "border-box",
            ...(customHeightPx
              ? {
                  height: `${customHeightPx}px`,
                  minHeight: `${customHeightPx}px`,
                  "--panorama-custom-h": `${customHeightPx}px`,
                }
              : {}),
          } as React.CSSProperties
        }
      />
      {typeof document !== "undefined" &&
        createPortal(
          <aside
            ref={portalRef}
            className="panorama-film-reel-fixed"
            data-nosnippet=""
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              width: "100%",
              zIndex: FILM_Z,
              boxSizing: "border-box",
              margin: 0,
              pointerEvents: "none",
              visibility: "hidden",
            }}
            aria-label={
              customBanner?.alt
                ? `Sponsored advertisement: ${customBanner.alt}`
                : "Sponsored advertisement: PsyopAnime"
            }
          >
            <FilmReelBody
              slots={slots}
              filmReelStyle={filmReelStyle}
              customBanner={customBanner}
              customHeightPx={customHeightPx}
              onSlideClick={handleSlideClick}
              onBannerError={handleBannerError}
            />
          </aside>,
          document.body,
        )}
    </>
  );
}
