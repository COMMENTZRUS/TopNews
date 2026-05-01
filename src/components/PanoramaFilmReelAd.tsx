import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Ad slot block height; prior base was 125px, +10% = ~138. */
const SLOT_HEIGHT_PX = 138;
/** 30% darker: brightness(0.7). */
const FILM_BRIGHTNESS = 0.7;
/** Sprocket band is drawn inside the top/bottom “padding” zone. Keep V-pad just below this so there is no large purple bar between the holes and the ads. */
const SPROCKET_INSET_PX = 2;
const SPROCKET_H_PX = 7;
/** Inset + band height ≈ 9; use 10px V-padding so a 1px gap from sprocket to ad row, not ~26px of empty purple. */
const FILM_V_PAD_PX = 10;
const FILM_H_PAD_PX = 56;
const FILM_STRIP_HEIGHT_PX = FILM_V_PAD_PX * 2 + SLOT_HEIGHT_PX;
/** Sprocket hole pattern: white square + gap, 50% smaller than 10px / 16px period (→ 5px + 8px, period 13). */
const SPROCKET_SQUARE_PX = 5;
const SPROCKET_PATTERN_PERIOD_PX = 13;
const sprocketHoleGradient = `repeating-linear-gradient(90deg, rgba(255,255,255,0.5) 0px, rgba(255,255,255,0.5) ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_SQUARE_PX}px, transparent ${SPROCKET_PATTERN_PERIOD_PX}px)`;
const FILM_Z = 6;

type PanoramaFilmReelAdProps = {
  placementId?: string;
  publisherId?: string;
};

function SideBanner({
  href,
  label,
  headline,
  cta,
  accent,
}: {
  href: string;
  label: string;
  headline: string;
  cta: string;
  accent: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener sponsored"
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        borderRadius: "3px",
        overflow: "hidden",
        border: "1px solid rgba(25, 20, 50, 0.22)",
        height: `${SLOT_HEIGHT_PX}px`,
        background: "#f7f7fb",
        color: "#0d0f1f",
        padding: "5px 8px 4px",
        boxSizing: "border-box",
        textDecoration: "none",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: "6px", alignItems: "center" }}>
        <strong style={{ fontSize: "10px", letterSpacing: "0.06em" }}>{label}</strong>
        <span
          style={{
            fontSize: "9px",
            color: "#5a6289",
            border: "1px solid rgba(90, 98, 137, 0.35)",
            borderRadius: "999px",
            padding: "0 5px",
            lineHeight: 1.2,
          }}
        >
          Ad
        </span>
      </div>
      <p style={{ margin: "4px 0 5px", fontSize: "12px", lineHeight: 1.1, fontWeight: 700 }}>
        {headline}
      </p>
      <span
        style={{
          display: "inline-flex",
          width: "fit-content",
          borderRadius: "4px",
          padding: "2px 7px",
          background: accent,
          color: "#fff",
          fontSize: "9px",
          fontWeight: 700,
          lineHeight: 1.2,
        }}
      >
        {cta}
      </span>
    </a>
  );
}

function SideImageAd({ href, src, alt }: { href: string; src: string; alt: string }) {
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
      }}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </a>
  );
}

const filmStripBackground =
  "linear-gradient(180deg, #2a2357 0%, #6c5bb8 12%, #241b4c 26%, #241b4c 74%, #6c5bb8 88%, #2a2357 100%)";

const filmStripInsetShadow = "inset 0 1px 0 rgba(255,255,255,0.26), inset 0 -1px 0 rgba(0,0,0,0.42)";

/** Film art (gradient + sprocket holes + 4 ad slots) — also portaled to `document.body`. */
function FilmReelBody() {
  return (
    <div
      style={{
        width: "100%",
        minHeight: `${FILM_STRIP_HEIGHT_PX}px`,
        height: `${FILM_STRIP_HEIGHT_PX}px`,
        padding: `${FILM_V_PAD_PX}px ${FILM_H_PAD_PX}px`,
        position: "relative",
        overflow: "hidden",
        boxSizing: "border-box",
      }}
    >
      {/* Dark tint applies only to the “film” shell (gradient + sprockets), not the ad cards / image. */}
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
      <div
        style={{
          position: "relative",
          zIndex: 1,
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: "18px",
          minWidth: 0,
        }}
      >
        <SideBanner
          href="https://topnews.network/crypto"
          label="LEDGER"
          headline="Keep your crypto secure"
          cta="Shop now"
          accent="linear-gradient(90deg, #4a4f63, #2a2f3f)"
        />
        <SideBanner
          href="https://topnews.network/crypto"
          label="NEXO"
          headline="Earn up to 16% crypto"
          cta="Start earning"
          accent="linear-gradient(90deg, #00b88f, #33d17a)"
        />
        <SideBanner
          href="https://topnews.network/crypto"
          label="BINANCE.US"
          headline="Buy crypto with low fees"
          cta="Get started"
          accent="linear-gradient(90deg, #d8a300, #f1b933)"
        />
        <SideImageAd
          href="https://psyopanime.ai"
          src="/psyopanime-ad.png"
          alt="PsyopAnime sponsored creative"
        />
      </div>
    </div>
  );
}

/**
 * Table layouts often clip 100vw “bleed” margins. We reserve height in the feed, then port the
 * film strip to `body` and paint it with `position: fixed` and `left:0; width:100vw` so it
 * is truly edge-to-edge, syncing `top` to the sizer on scroll/resize.
 */
export default function PanoramaFilmReelAd({
  placementId: _placementId = "catalog-topnews-network-display-300x250",
  publisherId: _publisherId = "pub_topnews_network",
}: PanoramaFilmReelAdProps) {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const rafId = useRef(0);
  const [yTop, setYTop] = useState<number | null>(null);

  const onScrollOrResize = useCallback(() => {
    cancelAnimationFrame(rafId.current);
    rafId.current = requestAnimationFrame(() => {
      const el = sizerRef.current;
      if (!el) return;
      setYTop(el.getBoundingClientRect().top);
    });
  }, []);

  useLayoutEffect(() => {
    const el = sizerRef.current;
    if (!el) return;
    setYTop(el.getBoundingClientRect().top);
    const ro = new ResizeObserver(() => onScrollOrResize());
    ro.observe(el);
    window.addEventListener("scroll", onScrollOrResize, { capture: true, passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", onScrollOrResize, { capture: true } as const);
      window.removeEventListener("resize", onScrollOrResize);
      cancelAnimationFrame(rafId.current);
    };
  }, [onScrollOrResize]);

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
      {yTop !== null &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="panorama-film-reel-fixed"
            style={{
              position: "fixed",
              top: yTop,
              left: 0,
              width: "100vw",
              zIndex: FILM_Z,
              boxSizing: "border-box",
              margin: 0,
            }}
            role="region"
            aria-label="Sponsored Panorama film strip"
          >
            <FilmReelBody />
          </div>,
          document.body,
        )}
    </>
  );
}
