import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  emitPanoramaImpression,
  fetchPanoramaDisplayAd,
  resolvePanoramaAssetUrl,
  type PanoramaDisplayDecision,
} from "../lib/panoramaMarket";

/** Optimized WebP ad-reel slots (~19–40 KB each vs 640–945 KB PNGs). */
import adReelSword from "../assets/commentmemes/ad-reel/ad-sword.webp";
import adReelBoat from "../assets/commentmemes/ad-reel/ad-boat.webp";
import adReelArmy from "../assets/commentmemes/ad-reel/ad-army.webp";
import adReelReporter from "../assets/commentmemes/ad-reel/ad-reporter.webp";

const SLOT_HEIGHT_PX = 138;
const FILM_BRIGHTNESS = 0.7;
const SPROCKET_INSET_PX = 2;
const SPROCKET_H_PX = 7;
const FILM_V_PAD_PX = 10;
const FILM_H_PAD_PX = 56;
const FILM_STRIP_HEIGHT_PX = FILM_V_PAD_PX * 2 + SLOT_HEIGHT_PX;
const SPROCKET_SQUARE_PX = 5;
const SPROCKET_PATTERN_PERIOD_PX = 13;
const sprocketHoleGradient = `repeating-linear-gradient(90deg, rgba(255,255,255,0.5) 0px, rgba(255,255,255,0.5) ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_PATTERN_PERIOD_PX}px)`;
const FILM_Z = 200;

const PSYOP_ANIME_HREF = "https://psyopanime.ai";

/** Insert this ad after every N feed headlines (1-based index in the list). */
export const PANORAMA_FILM_REEL_EVERY_N_ROWS = 20;

const FILM_STRIP_IMAGE_URLS: [string, string, string, string] = [
  adReelSword,
  adReelBoat,
  adReelReporter,
  adReelArmy,
];

/** Deduplicate ad decision requests across multiple strips on the same page. */
const decisionPromiseCache = new Map<string, Promise<PanoramaDisplayDecision | null>>();

function getCachedDisplayAd(placementId: string, publisherId: string) {
  const key = `${placementId}:${publisherId}`;
  let pending = decisionPromiseCache.get(key);
  if (!pending) {
    pending = fetchPanoramaDisplayAd({ placementId, publisherId, adType: "static" });
    decisionPromiseCache.set(key, pending);
    window.setTimeout(() => decisionPromiseCache.delete(key), 60_000);
  }
  return pending;
}

function safeAdHref(raw: string | undefined): string {
  if (!raw) return PSYOP_ANIME_HREF;
  return /^https?:\/\//i.test(raw.trim()) ? raw.trim() : PSYOP_ANIME_HREF;
}

type PanoramaFilmReelAdProps = {
  placementId?: string;
  publisherId?: string;
};

function SideImageAd({
  href,
  src,
  alt,
}: {
  href: string;
  src: string;
  alt: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener sponsored"
      style={{
        display: "block",
        borderRadius: "3px",
        overflow: "hidden",
        border: "1px solid rgba(25, 20, 50, 0.22)",
        height: `${SLOT_HEIGHT_PX}px`,
        background: "#f7f7fb",
        pointerEvents: "auto",
      }}
    >
      <img
        src={src}
        alt={alt}
        loading="eager"
        decoding="async"
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </a>
  );
}

const filmStripBackground =
  "linear-gradient(180deg, #2a2357 0%, #6c5bb8 12%, #241b4c 26%, #241b4c 74%, #6c5bb8 88%, #2a2357 100%)";

const filmStripInsetShadow = "inset 0 1px 0 rgba(255,255,255,0.26), inset 0 -1px 0 rgba(0,0,0,0.42)";

type FilmSlot = { href: string; src: string; alt: string };

const FilmReelBody = memo(function FilmReelBody({ slots }: { slots: FilmSlot[] }) {
  const [activeSlide, setActiveSlide] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const goToSlide = useCallback(
    (index: number) => {
      const clamped = ((index % slots.length) + slots.length) % slots.length;
      setActiveSlide(clamped);
    },
    [slots.length],
  );

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartX.current = t.clientX;
    touchStartY.current = t.clientY;
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (touchStartX.current === null || touchStartY.current === null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - touchStartX.current;
      const dy = t.clientY - touchStartY.current;
      touchStartX.current = null;
      touchStartY.current = null;
      if (Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(dy)) {
        goToSlide(activeSlide + (dx < 0 ? 1 : -1));
      }
    },
    [activeSlide, goToSlide],
  );

  return (
    <div
      className="panorama-film-strip"
      style={{
        width: "100%",
        minHeight: `${FILM_STRIP_HEIGHT_PX}px`,
        height: `${FILM_STRIP_HEIGHT_PX}px`,
        padding: `${FILM_V_PAD_PX}px ${FILM_H_PAD_PX}px`,
        position: "relative",
        overflow: "hidden",
        boxSizing: "border-box",
        pointerEvents: "none",
      }}
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
          filter: `brightness(${FILM_BRIGHTNESS})`,
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: filmStripBackground,
            boxShadow: filmStripInsetShadow,
          }}
        />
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
      </div>

      {/* Desktop: 4-across film strip. Mobile (<=640px): GPU translate3d 4-slide swipeable carousel. */}
      <div
        className="panorama-film-viewport"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className="panorama-film-track"
          style={{
            position: "relative",
            zIndex: 1,
            display: "grid",
            gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
            gap: "18px",
            minWidth: 0,
            pointerEvents: "none",
            transform: `translate3d(-${activeSlide * 100}%, 0, 0)`,
          }}
        >
          {slots.map((slot, i) => (
            <div key={`${i}-${slot.src}`} className="panorama-film-slide">
              <SideImageAd
                href={slot.href}
                src={slot.src}
                alt={slot.alt}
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
      <div className="panorama-carousel-dots" aria-label="Ad carousel slides">
        {slots.map((slot, i) => (
          <button
            key={`dot-${i}-${slot.src}`}
            type="button"
            className={
              i === activeSlide
                ? "panorama-carousel-dot panorama-carousel-dot--active"
                : "panorama-carousel-dot"
            }
            aria-label={`Slide ${i + 1} of ${slots.length}`}
            aria-pressed={i === activeSlide}
            onClick={() => goToSlide(i)}
          />
        ))}
      </div>
    </div>
  );
});

/**
 * Reserves height in the feed table and portals the full-bleed film strip to `document.body`.
 * Scroll positioning mutates `transform: translate3d(...)` directly on the portal DOM node
 * inside rAF so scrolling causes zero React re-renders.
 */
export default function PanoramaFilmReelAd({
  placementId = "catalog-topnews-network-display-300x250",
  publisherId = "pub_topnews_network",
}: PanoramaFilmReelAdProps) {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const rafId = useRef(0);
  const impressionSentRef = useRef(false);
  const [liveDecision, setLiveDecision] = useState<PanoramaDisplayDecision | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getCachedDisplayAd(placementId, publisherId).then((data) => {
      if (!cancelled) setLiveDecision(data);
    });
    return () => {
      cancelled = true;
    };
  }, [placementId, publisherId]);

  useEffect(() => {
    impressionSentRef.current = false;
  }, [liveDecision?.decisionId]);

  useEffect(() => {
    const el = sizerRef.current;
    if (!el || !liveDecision?.campaignId || !liveDecision.creativeId || !liveDecision.decisionId) return;
    if (impressionSentRef.current) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting || entry.intersectionRatio < 0.5) return;
        if (impressionSentRef.current) return;
        impressionSentRef.current = true;
        void emitPanoramaImpression({
          placementId,
          publisherId,
          campaignId: liveDecision.campaignId,
          creativeId: liveDecision.creativeId,
          decisionId: liveDecision.decisionId,
          adType: (liveDecision.adType as "static" | "video" | "dynamic") || "static",
          context: { viewabilityRatio: entry.intersectionRatio },
        });
        observer.disconnect();
      },
      { threshold: [0.5] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [liveDecision, placementId, publisherId]);

  const slots = useMemo<FilmSlot[]>(() => {
    const fallbackSlots: FilmSlot[] = FILM_STRIP_IMAGE_URLS.map((src) => ({
      href: PSYOP_ANIME_HREF,
      src,
      alt: "PsyopAnime sponsored creative",
    }));
    const liveUrl = liveDecision?.creative?.assetUrl
      ? resolvePanoramaAssetUrl(liveDecision.creative.assetUrl)
      : null;
    if (!liveUrl) return fallbackSlots;
    const liveHref = safeAdHref(liveDecision?.creative?.clickUrl);
    const liveAlt = liveDecision?.creative?.title || "Sponsored Panorama display ad";
    const liveSlot: FilmSlot = { href: liveHref, src: liveUrl, alt: liveAlt };
    return [fallbackSlots[0], liveSlot, liveSlot, fallbackSlots[3]];
  }, [liveDecision]);

  const syncPosition = useCallback(() => {
    const sizer = sizerRef.current;
    const portal = portalRef.current;
    if (!sizer || !portal) return;
    const rect = sizer.getBoundingClientRect();
    const isOffscreen = rect.bottom < -40 || rect.top > window.innerHeight + 40;
    if (isOffscreen) {
      portal.style.visibility = "hidden";
      return;
    }
    portal.style.visibility = "visible";
    portal.style.transform = `translate3d(0, ${Math.round(rect.top)}px, 0)`;
  }, []);

  const onScrollOrResize = useCallback(() => {
    if (rafId.current) return;
    rafId.current = requestAnimationFrame(() => {
      rafId.current = 0;
      syncPosition();
    });
  }, [syncPosition]);

  useLayoutEffect(() => {
    const el = sizerRef.current;
    if (!el) return;
    syncPosition();
    const ro = new ResizeObserver(() => onScrollOrResize());
    ro.observe(el);
    window.addEventListener("scroll", onScrollOrResize, { capture: true, passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", onScrollOrResize, { capture: true } as const);
      window.removeEventListener("resize", onScrollOrResize);
      if (rafId.current) cancelAnimationFrame(rafId.current);
      rafId.current = 0;
    };
  }, [onScrollOrResize, syncPosition]);

  return (
    <>
      <div
        ref={sizerRef}
        className="panorama-film-sizer"
        aria-hidden
        style={{
          width: "100%",
          minWidth: 0,
          height: `${FILM_STRIP_HEIGHT_PX}px`,
          minHeight: `${FILM_STRIP_HEIGHT_PX}px`,
          margin: 0,
          padding: 0,
          lineHeight: 0,
          fontSize: 0,
          boxSizing: "border-box",
        }}
      />
      {typeof document !== "undefined" &&
        createPortal(
          <div
            ref={portalRef}
            className="panorama-film-reel-fixed"
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              width: "100vw",
              zIndex: FILM_Z,
              boxSizing: "border-box",
              margin: 0,
              pointerEvents: "none",
              willChange: "transform",
              visibility: "hidden",
            }}
            role="region"
            aria-label="Sponsored Panorama film strip"
          >
            <FilmReelBody slots={slots} />
          </div>,
          document.body,
        )}
    </>
  );
}
