import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  emitPanoramaImpression,
  fetchPanoramaDisplayAd,
  resolvePanoramaAssetUrl,
  type PanoramaDisplayDecision,
} from "../lib/panoramaMarket";

/** Static imports: slot order is fixed at build time (no `glob` key / path matching issues). */
import adReelSword from "../assets/commentmemes/ad-reel/HHFN2HaasAEOlSA.jpg";
import adReelBoat from "../assets/commentmemes/ad-reel/Screenshot 2026-05-01 at 02-30-19 PsyopAnime on X World War 11 shit i'm so behind https __t.co_g0tLOjKgXO _ X.png";
import adReelArmy from "../assets/commentmemes/ad-reel/Screenshot 2026-04-25 at 23-44-15 PsyopAnime on X WHCA UPDATE https __t.co_wMc2VjPc6L _ X.png";
import adReelReporter from "../assets/commentmemes/ad-reel/Screenshot 2026-05-01 at 02-27-44 PsyopAnime on X JPMorgan leading the way in employee benefits https __t.co_1LzG3LTTJr _ X.png";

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
/** Above feed chrome / table paint so the portaled strip stays visible. */
const FILM_Z = 200;

const PSYOP_ANIME_HREF = "https://psyopanime.ai";

/** Insert this ad after every N feed headlines (1-based index in the list). */
export const PANORAMA_FILM_REEL_EVERY_N_ROWS = 20;

/**
 * Left → right: sword (HHFN2), WW11, reporter (JPMorgan), WHCA update last.
 */
const FILM_STRIP_IMAGE_URLS: [string, string, string, string] = [
  adReelSword,
  adReelBoat,
  adReelReporter,
  adReelArmy,
];


type PanoramaFilmReelAdProps = {
  placementId?: string;
  publisherId?: string;
};

function SideImageAd({
  href,
  src,
  alt,
  imgLoading = "lazy",
}: {
  href: string;
  src: string;
  alt: string;
  imgLoading?: "lazy" | "eager";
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
        loading={imgLoading}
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

/** Film art (gradient + sprocket holes + 4 ad slots) — also portaled to `document.body`. */
function FilmReelBody({ slots }: { slots: FilmSlot[] }) {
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
        pointerEvents: "none",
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
          pointerEvents: "none",
        }}
      >
        {slots.map((slot, i) => (
          <SideImageAd
            key={`${i}-${slot.src}`}
            href={slot.href}
            src={slot.src}
            alt={slot.alt}
            imgLoading="eager"
          />
        ))}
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
  placementId = "catalog-topnews-network-display-300x250",
  publisherId = "pub_topnews_network",
}: PanoramaFilmReelAdProps) {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const rafId = useRef(0);
  const impressionSentRef = useRef(false);
  const [yTop, setYTop] = useState<number | null>(null);
  const [liveDecision, setLiveDecision] = useState<PanoramaDisplayDecision | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchPanoramaDisplayAd({ placementId, publisherId, adType: "static" }).then((data) => {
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

  const fallbackSlots: FilmSlot[] = FILM_STRIP_IMAGE_URLS.map((src) => ({
    href: PSYOP_ANIME_HREF,
    src,
    alt: "PsyopAnime sponsored creative",
  }));

  const slots: FilmSlot[] = (() => {
    const liveUrl = liveDecision?.creative?.assetUrl
      ? resolvePanoramaAssetUrl(liveDecision.creative.assetUrl)
      : null;
    if (!liveUrl) return fallbackSlots;
    const liveHref = liveDecision?.creative?.clickUrl || PSYOP_ANIME_HREF;
    const liveAlt = liveDecision?.creative?.title || "Sponsored Panorama display ad";
    const liveSlot: FilmSlot = { href: liveHref, src: liveUrl, alt: liveAlt };
    return [fallbackSlots[0], liveSlot, liveSlot, fallbackSlots[3]];
  })();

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
              pointerEvents: "none",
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
