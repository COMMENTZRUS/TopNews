import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { trackCategoryLinkClick, trackHubLinkClick } from "../lib/analytics";
import { getHubMenuRows, type HubId } from "../lib/categoryInstances";
import { prefetchCategoryRoute } from "../lib/feedPrefetch";

const hubLogoSlotBase: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  margin: "0 auto 8px",
  width: "min(90vw, 460px)",
  minWidth: 0,
  maxWidth: "100%",
  boxSizing: "border-box",
};

/** Main hub: serif + arrows — do not clip. */
export const hubLogoSlotMainStyle: CSSProperties = {
  ...hubLogoSlotBase,
  minHeight: "clamp(150px, 28vw, 248px)",
};

/** Denizen / Degen: fixed band + clip so logos align identically across hubs. */
export const hubLogoSlotImageStyle: CSSProperties = {
  ...hubLogoSlotBase,
  justifyContent: "center",
  alignItems: "center",
  height: "clamp(150px, 34vw, 248px)",
  overflow: "hidden",
  position: "relative",
  zIndex: 1,
};

/**
 * Denizen art is a wide PNG with lots of transparent / letterboxed canvas; a fixed 248px-tall
 * “band” leaves a big white strip above the links. Shrink-wrap height (min auto) like Degen’s
 * tighter visual, with a soft max so exports don’t blow the layout.
 */
export const hubLogoSlotDenizenStyle: CSSProperties = {
  ...hubLogoSlotBase,
  width: "min(88vw, 380px)",
  height: "auto",
  minHeight: "auto",
  maxHeight: "none",
  overflow: "visible",
  margin: "4px auto 6px",
  gap: "0px",
  lineHeight: 0,
  position: "relative",
  zIndex: 1,
};

/** Matches original main hub flank links (shared uniform emoji sizing with bottom category emojis). */
export const hubSideLinkStyle: CSSProperties = {
  color: "#000",
  textDecoration: "none",
  fontSize: "var(--tn-emoji-size, clamp(32px, 3.8vw, 40px))",
  lineHeight: 1,
  flexShrink: 0,
  padding: "4px 8px",
  display: "inline-flex",
  alignItems: "center",
  gap: "2px",
};

/** Slightly smaller flanks on `/denizen` and `/degen` to match reduced hub body type. */
function hubFlankLinkStyle(hub: HubRoute): CSSProperties {
  if (hub === "main") return hubSideLinkStyle;
  return {
    ...hubSideLinkStyle,
    fontSize: "clamp(24px, 3.4vw, 34px)",
  };
}

/**
 * Crop to top of wide/tall exports so only the real logo shows; image ignores pointer
 * so it can’t steal clicks from the HTML menu below.
 */
export function HubBrandedLogoImage({
  src,
  alt,
  zoom = 1,
  yOffset = 0,
  /** When false, the image keeps its natural height (capped) so fixed-height bands don’t show empty white under the art. */
  growToFillSlot = true,
  /** Trims empty canvas from the bottom of the PNG (percentage of image box height). Denizen exports often need a small trim. */
  cropBottomPercent = 0,
}: {
  src: string;
  alt: string;
  zoom?: number;
  yOffset?: number;
  growToFillSlot?: boolean;
  cropBottomPercent?: number;
}) {
  const clipPath =
    cropBottomPercent > 0 ? `inset(0 0 ${cropBottomPercent}% 0)` : undefined;

  if (!growToFillSlot) {
    /** Fit full 1000×667 logo cleanly without clipping against the news table below. */
    const maxH = Math.round(170 * Math.max(zoom, 1));
    return (
      <div
        style={{
          width: "100%",
          lineHeight: 0,
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <img
          src={src}
          alt={alt}
          width={1000}
          height={667}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          style={{
            width: "100%",
            maxWidth: "100%",
            height: "auto",
            maxHeight: `min(${maxH}px, 42vh)`,
            objectFit: "contain",
            objectPosition: "center center",
            display: "block",
            flexShrink: 0,
            clipPath,
            transform: yOffset ? `translateY(${yOffset}px)` : undefined,
            pointerEvents: "none",
            userSelect: "none",
          }}
        />
      </div>
    );
  }

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        flex: "1 1 auto",
        minHeight: 0,
        overflow: "hidden",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <img
        src={src}
        alt={alt}
        width={1000}
        height={667}
        loading="eager"
        fetchPriority="high"
        decoding="async"
        style={{
          width: `${100 * zoom}%`,
          maxWidth: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "center center",
          clipPath,
          display: "block",
          transform: `translateY(${yOffset}px)`,
          pointerEvents: "none",
          userSelect: "none",
        }}
      />
    </div>
  );
}

export type HubRoute = HubId;

const CLASSIC_HOME_ARIA = "Back to Top News home menu";

function ClassicEmoji({ src, fallback, alt }: { src?: string; fallback: string; alt: string }) {
  return (
    <span
      aria-hidden
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "1em", height: "1em" }}
    >
      {src ? (
        <>
          <img
            src={src}
            alt={alt}
            width={40}
            height={40}
            decoding="async"
            style={{ width: "1em", height: "1em", display: "block", objectFit: "contain" }}
            onError={(e) => {
              e.currentTarget.style.display = "none";
              const fallbackEl = e.currentTarget.nextElementSibling as HTMLElement | null;
              if (fallbackEl) fallbackEl.style.display = "inline";
            }}
          />
          <span style={{ display: "none" }}>{fallback}</span>
        </>
      ) : (
        fallback
      )}
    </span>
  );
}

/**
 * Centered compact rows matching the original TopNews / Denizen / Degen menu style.
 * Scales smoothly on mobile so rows stay centered and links never wrap mid-label or collide with flanks.
 */
export function HubCategoryNavigation({
  hub = "main",
  navMarginTop = "4px",
}: {
  hub?: HubRoute;
  navMarginTop?: string;
}) {
  const leftIsHomeSmiley = hub === "denizen";
  const rightIsHomeSmiley = hub === "degen";
  const rows = getHubMenuRows(hub);

  return (
    <nav
      aria-label="Categories"
      className={`tn-hub-nav tn-hub-nav--${hub}`}
      style={{ marginTop: navMarginTop }}
    >
      {leftIsHomeSmiley ? (
        <Link
          to="/"
          className="tn-hub-flank tn-hub-flank--left"
          style={hubFlankLinkStyle(hub)}
          aria-label={CLASSIC_HOME_ARIA}
          onClick={() => trackHubLinkClick("main", hub)}
        >
          <span aria-hidden>{"<"}</span>
          <ClassicEmoji fallback="🙂" alt="smile emoji" />
        </Link>
      ) : (
        <Link
          to="/denizen"
          className="tn-hub-flank tn-hub-flank--left"
          style={hubFlankLinkStyle(hub)}
          aria-label="Open Denizen hub"
          onClick={() => trackHubLinkClick("denizen", hub)}
        >
          <span aria-hidden>{"<"}</span>
          <ClassicEmoji fallback="😇" alt="angel emoji" />
        </Link>
      )}

      <div className="tn-hub-rows">
        {rows.map((row, rowIdx) => (
          <div key={rowIdx} className="tn-hub-row">
            {row.map((item) => (
              <Link
                key={item.pathPrefix}
                className="tn-hub-link"
                style={{ color: item.accent }}
                to={item.pathPrefix}
                onClick={() => trackCategoryLinkClick(item, "hub_menu")}
                onPointerEnter={() => prefetchCategoryRoute(item.pathPrefix)}
                onFocus={() => prefetchCategoryRoute(item.pathPrefix)}
                onTouchStart={() => prefetchCategoryRoute(item.pathPrefix)}
              >
                <u>{item.title}</u>
              </Link>
            ))}
          </div>
        ))}
      </div>

      {hub === "main" ? (
        <div className="tn-hub-main-emojis">
          <Link
            className="tn-hub-link tn-hub-link--emoji tn-hub-emoji--awesome"
            to="/awesome-news"
            title="Awesome News"
            aria-label="Awesome News"
            onClick={() => trackCategoryLinkClick("/awesome-news", "hub_emoji")}
            onPointerEnter={() => prefetchCategoryRoute("/awesome-news")}
            onFocus={() => prefetchCategoryRoute("/awesome-news")}
            onTouchStart={() => prefetchCategoryRoute("/awesome-news")}
          >
            🤩
          </Link>
          <Link
            className="tn-hub-link tn-hub-link--emoji tn-hub-emoji--rich"
            to="/a-rich-mans-news"
            title="A Rich Mans News"
            aria-label="A Rich Mans News"
            onClick={() => trackCategoryLinkClick("/a-rich-mans-news", "hub_emoji")}
          >
            🤑
          </Link>
          <Link
            className="tn-hub-link tn-hub-link--emoji tn-hub-emoji--brutal"
            to="/brutal-news"
            title="Brutal News"
            aria-label="Brutal News"
            onClick={() => trackCategoryLinkClick("/brutal-news", "hub_emoji")}
            onPointerEnter={() => prefetchCategoryRoute("/brutal-news")}
            onFocus={() => prefetchCategoryRoute("/brutal-news")}
            onTouchStart={() => prefetchCategoryRoute("/brutal-news")}
          >
            😬
          </Link>
        </div>
      ) : null}

      {rightIsHomeSmiley ? (
        <Link
          to="/"
          className="tn-hub-flank tn-hub-flank--right"
          style={hubFlankLinkStyle(hub)}
          aria-label={CLASSIC_HOME_ARIA}
          onClick={() => trackHubLinkClick("main", hub)}
        >
          <span aria-hidden>🙂</span>
          <span aria-hidden>{">"}</span>
        </Link>
      ) : (
        <Link
          to="/degen"
          className="tn-hub-flank tn-hub-flank--right"
          style={hubFlankLinkStyle(hub)}
          aria-label="Open Degen hub"
          onClick={() => trackHubLinkClick("degen", hub)}
        >
          <ClassicEmoji src="/demon-emoji.png" fallback="😈" alt="devil emoji" />
          <span aria-hidden>{">"}</span>
        </Link>
      )}
    </nav>
  );
}

type ShellProps = {
  logo: ReactNode;
  /** Use fixed crop slot for bundled logo PNGs; default keeps main serif layout uncropped. */
  variant?: "main" | "image";
  /** Which hub is shown — controls 🙂 home flank on `/denizen` and `/degen`. */
  hub?: HubRoute;
};

/** Centered shell: logo + shared hub menu on `/`, `/denizen`, and `/degen`. */
export function TopNewsMenuShell({
  logo,
  variant = "main",
  hub = "main",
}: ShellProps) {
  const logoSlotStyle =
    variant === "image" ? hubLogoSlotImageStyle : hubLogoSlotMainStyle;
  const navMarginTop = "4px";
  const hubHeading =
    hub === "denizen" ? "Denizen News" : hub === "degen" ? "Degen News" : "TopNews Network";

  return (
    <div className="tn-hub-shell">
      <main className={`tn-hub-shell-inner tn-hub-shell-inner--${hub}`}>
        <header>
          <h1 className="tn-sr-only">{hubHeading}</h1>
          <div
            aria-label="Top News logo"
            className={`tn-hub-logo-slot tn-hub-logo-slot--${variant}`}
            style={logoSlotStyle}
          >
            {logo}
          </div>
        </header>
        <HubCategoryNavigation hub={hub} navMarginTop={navMarginTop} />
      </main>
      <footer className="tn-sr-only">TopNews Network — Unstoppable Code LLC</footer>
    </div>
  );
}
