import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Full-resolution high-quality WebP ad-reel slots (~78–174 KB each vs 642–945 KB PNGs) for crisp Retina/desktop text. */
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
        borderRadius: "2px",
        overflow: "hidden",
        border: "none",
        boxSizing: "border-box",
        pointerEvents: "auto",
      }}
    >
      <img
        className="panorama-film-img"
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
      />
    </a>
  );
}

const filmStripBackground =
  "linear-gradient(180deg, #2a2357 0%, #6c5bb8 12%, #241b4c 26%, #241b4c 74%, #6c5bb8 88%, #2a2357 100%)";

const filmStripInsetShadow = "inset 0 1px 0 rgba(255,255,255,0.26), inset 0 -1px 0 rgba(0,0,0,0.42)";

type FilmSlot = { href: string; src: string; alt: string };

const FilmReelBody = memo(function FilmReelBody({
  slots,
  initialPair = 0,
}: {
  slots: FilmSlot[];
  initialPair?: number;
}) {
  const pairCount = Math.max(1, Math.ceil(slots.length / 2));
  const normalizedInitialPair = ((initialPair % pairCount) + pairCount) % pairCount;
  const [activeSlide, setActiveSlide] = useState(normalizedInitialPair * 2);
  const [activePair, setActivePair] = useState(normalizedInitialPair);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  const stepCarousel = useCallback(
    (delta: number) => {
      const isMobile = typeof window !== "undefined" && window.innerWidth <= 640;
      if (isMobile) {
        setActiveSlide((prev) => {
          const next = ((prev + delta) % slots.length + slots.length) % slots.length;
          setActivePair(Math.floor(next / 2) % pairCount);
          return next;
        });
      } else {
        setActivePair((prev) => {
          const next = ((prev + delta) % pairCount + pairCount) % pairCount;
          setActiveSlide(next * 2);
          return next;
        });
      }
    },
    [pairCount, slots.length],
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
        stepCarousel(dx < 0 ? 1 : -1);
      }
    },
    [stepCarousel],
  );

  return (
    <div
      className="panorama-film-strip"
      style={{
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

      {/* Ultrawide (>=1800px): 4-across. Standard desktop (641-1799px): crisp 2-across carousel. Mobile (<=640px): 1-up carousel. */}
      <div
        className="panorama-film-viewport"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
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
              "--panorama-pair-index": activePair,
            } as React.CSSProperties
          }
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
        onClick={() => stepCarousel(-1)}
      >
        ‹
      </button>
      <button
        type="button"
        className="panorama-carousel-btn panorama-carousel-btn--next"
        aria-label="Next ad slide"
        onClick={() => stepCarousel(1)}
      >
        ›
      </button>
    </div>
  );
});

/**
 * Reserves height in the feed table and portals the full-bleed film strip to `document.body`.
 * Scroll positioning mutates `transform: translate3d(...)` directly on the portal DOM node
 * inside rAF so scrolling causes zero React re-renders.
 */
export default function PanoramaFilmReelAd({ stripIndex = 0 }: { stripIndex?: number }) {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const rafId = useRef(0);

  const slots = useMemo<FilmSlot[]>(
    () =>
      FILM_STRIP_IMAGE_URLS.map((src) => ({
        href: PSYOP_ANIME_HREF,
        src,
        alt: "PsyopAnime sponsored creative",
      })),
    [],
  );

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
              right: 0,
              width: "100%",
              zIndex: FILM_Z,
              boxSizing: "border-box",
              margin: 0,
              pointerEvents: "none",
              visibility: "hidden",
            }}
            role="region"
            aria-label="Sponsored Panorama film strip"
          >
            <FilmReelBody slots={slots} initialPair={stripIndex} />
          </div>,
          document.body,
        )}
    </>
  );
}
