import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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

const PANORAMA_API_URL = (
  import.meta.env.VITE_PANORAMA_MARKET_API || "https://panorama-market-api-production.up.railway.app"
).replace(/\/$/, "");
const TOPNEWS_REEL_PUBLISHER_ID = (
  import.meta.env.VITE_PANORAMA_PUBLISHER_ID || "pub_topnews-network_102437"
).trim();
const TOPNEWS_REEL_PLACEMENT_ID = (
  import.meta.env.VITE_PANORAMA_REEL_PLACEMENT_ID || "pub_topnews-network_102437-1200x198-2da7"
).trim();

type PanoramaDecision = {
  decisionId?: string;
  decisionToken?: string;
  campaignId?: string;
  creativeId?: string;
  creative?: {
    clickUrl?: string;
    title?: string;
  };
};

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

function makePanoramaId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function requestPanoramaDecision(signal?: AbortSignal): Promise<PanoramaDecision | null> {
  try {
    const qs = new URLSearchParams({
      placementId: TOPNEWS_REEL_PLACEMENT_ID,
      publisherId: TOPNEWS_REEL_PUBLISHER_ID,
    });
    const res = await fetch(`${PANORAMA_API_URL}/v1/display/ads?${qs.toString()}`, {
      method: "GET",
      signal,
    });
    if (!res.ok || res.status === 204) return null;
    const json = (await res.json()) as { data?: PanoramaDecision };
    if (!json?.data?.campaignId || !json.data.decisionToken) return null;
    return json.data;
  } catch {
    return null;
  }
}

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
  onClick,
}: {
  href: string;
  src: string;
  alt: string;
  caption?: string;
  compactCaption?: boolean;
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

const FilmReelBody = memo(function FilmReelBody({
  slots,
  onSlideClick,
}: {
  slots: FilmSlot[];
  onSlideClick: (slideIndex: number, href: string) => void;
}) {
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
}: PanoramaFilmReelAdProps = {}) {
  const sizerRef = useRef<HTMLDivElement | null>(null);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const rafId = useRef(0);

  const correlationIdRef = useRef<string>(makePanoramaId("corr_tn"));
  const decisionRef = useRef<PanoramaDecision | null>(null);
  const pendingDecisionRef = useRef<Promise<PanoramaDecision | null> | null>(null);
  const impressionSentRef = useRef(false);
  const [liveHref, setLiveHref] = useState<string>(PSYOP_ANIME_HREF);

  const refreshDecision = useCallback((signal?: AbortSignal) => {
    const p = requestPanoramaDecision(signal).then((decision) => {
      if (decision) {
        decisionRef.current = decision;
        const safe = sanitizeHttpsHref(decision.creative?.clickUrl);
        if (safe) setLiveHref(safe);
      }
      return decision;
    });
    pendingDecisionRef.current = p;
    return p;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshDecision(controller.signal);
    return () => controller.abort();
  }, [refreshDecision]);

  useEffect(() => {
    const el = sizerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let dwellTimer: number | null = null;
    let cancelled = false;

    const emitImpression = async () => {
      if (impressionSentRef.current || cancelled) return;
      impressionSentRef.current = true;
      const decision =
        decisionRef.current ||
        (pendingDecisionRef.current ? await pendingDecisionRef.current : null);
      if (cancelled || !decision?.campaignId || !decision.decisionToken) {
        impressionSentRef.current = false;
        return;
      }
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
    };

    const io = new IntersectionObserver(
      (entries) => {
        if (impressionSentRef.current) return;
        const hit = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.45);
        if (hit) {
          if (dwellTimer === null) {
            dwellTimer = window.setTimeout(() => {
              dwellTimer = null;
              io.disconnect();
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
  }, [categoryKey, slotIndex]);

  const handleSlideClick = useCallback(
    (slideIndex: number, href: string) => {
      void (async () => {
        const decision =
          decisionRef.current ||
          (pendingDecisionRef.current ? await pendingDecisionRef.current : null);
        if (!decision?.campaignId || !decision.decisionToken) return;
        // Consume current click token and immediately rotate to a fresh decisionToken for repeat clicks.
        const usedToken = decision.decisionToken;
        decisionRef.current = null;
        void refreshDecision();
        try {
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
        compactCaption: slot.compactCaption,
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
            <FilmReelBody slots={slots} onSlideClick={handleSlideClick} />
          </div>,
          document.body,
        )}
    </>
  );
}
