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

type FilmSlot = {
  href: string;
  src: string;
  alt: string;
  caption?: string;
  compactCaption?: boolean;
  imgClassName?: string;
};

const FILM_STRIP_SLOTS: readonly {
  src: string;
  alt: string;
  caption?: string;
  compactCaption?: boolean;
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
    imgClassName: "panorama-film-img--crop-sub",
  },
  {
    src: adReelReporter,
    alt: "PsyopAnime — Some say there are cannons as large as a full moon..",
    caption: "Some say there are cannons as large as a full moon..",
    compactCaption: true,
    imgClassName: "panorama-film-img--crop-sub panorama-film-img--crop-left",
  },
  {
    src: adReelArmy,
    alt: "PsyopAnime — More details are emerging",
    caption: "More details are emerging",
    imgClassName: "panorama-film-img--crop-sub-top",
  },
];

function SideImageAd({
  href,
  src,
  alt,
  caption,
  compactCaption,
  imgClassName,
}: {
  href: string;
  src: string;
  alt: string;
  caption?: string;
  compactCaption?: boolean;
  imgClassName?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener sponsored"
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
        loading="lazy"
        decoding="async"
      />
      {caption ? (
        <span
          className={
            compactCaption
              ? "panorama-film-caption panorama-film-caption--compact"
              : "panorama-film-caption"
          }
          aria-hidden="true"
        >
          {caption}
        </span>
      ) : null}
    </a>
  );
}

const filmStripBackground =
  "linear-gradient(180deg, #2a2357 0%, #6c5bb8 12%, #241b4c 26%, #241b4c 74%, #6c5bb8 88%, #2a2357 100%)";

const filmStripInsetShadow = "inset 0 1px 0 rgba(255,255,255,0.26), inset 0 -1px 0 rgba(0,0,0,0.42)";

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

      {/* Desktop (>640px): 4-across film strip. Mobile (<=640px): 1-up swipeable carousel. */}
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
                compactCaption={slot.compactCaption}
                imgClassName={slot.imgClassName}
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
    </div>
  );
});

/**
 * Reserves height in the feed table and portals the full-bleed film strip to `document.body`
 * with `position: absolute` (zero `transform: translate3d`) so Chrome renders crisp native
 * Lanczos image scaling and subpixel-antialiased text instead of a GPU-mipmapped compositor layer.
 */
export default function PanoramaFilmReelAd() {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const rafId = useRef(0);

  const slots = useMemo<FilmSlot[]>(
    () =>
      FILM_STRIP_SLOTS.map((slot) => ({
        href: PSYOP_ANIME_HREF,
        src: slot.src,
        alt: slot.alt,
        caption: slot.caption,
        compactCaption: slot.compactCaption,
        imgClassName: slot.imgClassName,
      })),
    [],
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
    const el = sizerRef.current;
    if (!el) return;
    syncPosition();
    const ro = new ResizeObserver(() => scheduleSync());
    ro.observe(el);
    if (document.body) ro.observe(document.body);
    window.addEventListener("resize", scheduleSync, { passive: true });
    // Catch late layout shifts after initial feed rows or web fonts finish settling.
    const t1 = window.setTimeout(scheduleSync, 150);
    const t2 = window.setTimeout(scheduleSync, 600);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", scheduleSync);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      if (rafId.current) cancelAnimationFrame(rafId.current);
      rafId.current = 0;
    };
  }, [scheduleSync, syncPosition]);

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
