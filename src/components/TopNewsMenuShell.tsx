import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";

const hubLogoSlotBase: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  margin: "0 auto 8px",
  width: "30vw",
  minWidth: "350px",
  maxWidth: "1000px",
  boxSizing: "border-box",
};

/** Main hub: serif + arrows — do not clip. */
export const hubLogoSlotMainStyle: CSSProperties = {
  ...hubLogoSlotBase,
  minHeight: "248px",
};

/** Denizen / Degen: fixed band + clip so tall PNGs don’t show painted fake menus. */
export const hubLogoSlotImageStyle: CSSProperties = {
  ...hubLogoSlotBase,
  /** Avoid `justifyContent: center` from base — it leaves a tall empty band under the art before the nav. */
  justifyContent: "flex-start",
  alignItems: "stretch",
  minHeight: "248px",
  maxHeight: "248px",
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
  ...hubLogoSlotImageStyle,
  margin: "0 auto 0",
  gap: "0px",
  minHeight: "auto",
  maxHeight: "min(280px, 52vh)",
  lineHeight: 0,
};

/** Matches original main hub flank links (pixel-for-pixel with inherited 36px context). */
export const hubSideLinkStyle: CSSProperties = {
  color: "#000",
  textDecoration: "none",
  fontSize: "clamp(28px, 4vw, 40px)",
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
    /** Wide PNG + `width > 100%` was clipping “Denizen” on the right; fit inside the slot instead. */
    const maxH = Math.round(178 * Math.max(zoom, 1));
    return (
      <div
        style={{
          width: "100%",
          overflow: "hidden",
          lineHeight: 0,
          display: "flex",
          justifyContent: "center",
          alignItems: "flex-start",
        }}
      >
        <img
          src={src}
          alt={alt}
          width={1536}
          height={600}
          loading="lazy"
          fetchPriority="low"
          decoding="async"
          style={{
            width: "100%",
            maxWidth: "100%",
            height: "auto",
            maxHeight: `min(${maxH}px, 52vh)`,
            objectFit: "contain",
            objectPosition: "center top",
            display: "block",
            flexShrink: 0,
            clipPath,
            transform: `translateY(${yOffset}px)`,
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
        alignItems: "flex-start",
      }}
    >
      <img
        src={src}
        alt={alt}
        width={1536}
        height={600}
        loading="lazy"
        fetchPriority="low"
        decoding="async"
        style={{
          width: `${100 * zoom}%`,
          height: "100%",
          objectFit: "cover",
          objectPosition: "top center",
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

export type HubRoute = "main" | "denizen" | "degen";

const CLASSIC_HOME_ARIA = "Back to Top News home menu";
const CLASSIC_HALO_EMOJI =
  "https://s3.amazonaws.com/pix.iemoji.com/images/emoji/apple/ios-12/256/smiling-face-with-halo.png";
const CLASSIC_DEVIL_EMOJI =
  "https://s3.amazonaws.com/pix.iemoji.com/images/emoji/apple/ios-12/256/smiling-face-with-horns.png";
const CLASSIC_SMILE_EMOJI =
  "https://s3.amazonaws.com/pix.iemoji.com/images/emoji/apple/ios-12/256/slightly-smiling-face.png";

function ClassicEmoji({ src, fallback, alt }: { src: string; fallback: string; alt: string }) {
  return (
    <span
      aria-hidden
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "1em", height: "1em" }}
    >
      <img
        src={src}
        alt={alt}
        width={32}
        height={32}
        loading="lazy"
        fetchPriority="low"
        decoding="async"
        style={{ width: "1em", height: "1em", display: "block" }}
        onError={(e) => {
          e.currentTarget.style.display = "none";
          const fallbackEl = e.currentTarget.nextElementSibling as HTMLElement | null;
          if (fallbackEl) fallbackEl.style.display = "inline";
        }}
      />
      <span style={{ display: "none" }}>{fallback}</span>
    </span>
  );
}

/**
 * Same markup and inline styles as the historical main hub menu; wrapper supplies
 * `fontSize: 36px` so category `<a>` sizes match `/` exactly.
 * On `/denizen` and `/degen`, the matching flank uses 🙂 → `/` so the hub emoji isn’t redundant.
 */
export function HubCategoryNavigation({
  hub = "main",
  navMarginTop = "4px",
}: {
  hub?: HubRoute;
  /** Space between hub logo block and this nav (Denizen uses a tighter stack). */
  navMarginTop?: string;
}) {
  const leftIsHomeSmiley = hub === "denizen";
  const rightIsHomeSmiley = hub === "degen";

  return (
    <nav
      aria-label="Categories"
      style={{
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        width: "min(92vw, 820px)",
        marginLeft: "auto",
        marginRight: "auto",
        marginTop: navMarginTop,
        gap: "8px",
        position: "relative",
        zIndex: 4,
      }}
    >
      {leftIsHomeSmiley ? (
        <Link
          to="/"
          style={hubFlankLinkStyle(hub)}
          aria-label={CLASSIC_HOME_ARIA}
        >
          <span aria-hidden>{"<"}</span>
          <ClassicEmoji src={CLASSIC_SMILE_EMOJI} fallback="🙂" alt="smile emoji" />
        </Link>
      ) : (
        <Link
          to="/denizen"
          style={hubFlankLinkStyle(hub)}
          aria-label="Open Denizen hub"
        >
          <span aria-hidden>{"<"}</span>
          <ClassicEmoji src={CLASSIC_HALO_EMOJI} fallback="😇" alt="angel emoji" />
        </Link>
      )}

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          flex: "1 1 auto",
          minWidth: 0,
        }}
      >
        {hub === "denizen" ? (
          <>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#053eff", margin: "5px" }} to="/denizen/good-books">
                  <u>Books</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "purple", margin: "5px" }} to="/denizen/open-source-ai">
                  <u>Open Source AI</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "green", margin: "5px" }} to="/denizen/cool-hardware">
                  <u>Cool Hardware</u>
                </Link>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#5d6d2a", margin: "5px" }} to="/denizen/nature">
                  <u>Nature</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "red", margin: "5px" }} to="/denizen/health-and-fitness">
                  <u>{"Health & Fitness"}</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "orange", margin: "5px" }} to="/denizen/ai-agriculture">
                  <u>AI Agriculture</u>
                </Link>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "brown", margin: "5px" }} to="/denizen/online-courses">
                  <u>Learning Tools</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#122ea8", margin: "5px" }} to="/denizen/travel-destinations">
                  <u>Destinations</u>
                </Link>
              </div>
            </div>
          </>
        ) : hub === "degen" ? (
          <>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#053eff", margin: "5px" }} to="/degen/dark-ai">
                  <u>Dark AI</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "orange", margin: "5px" }} to="/degen/robotics">
                  <u>Robotics</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "green", margin: "5px" }} to="/degen/cyberhacks">
                  <u>CyberHacks</u>
                </Link>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#5d6d2a", margin: "5px" }} to="/degen/psychedelia">
                  <u>Psychedelia</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "black", margin: "5px" }} to="/degen/gangsta-rap">
                  <u>Gangsta Rap</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "purple", margin: "5px" }} to="/degen/politics">
                  <u>Politics</u>
                </Link>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "red", margin: "5px" }} to="/degen/sportsbetting">
                  <u>Sportsbetting</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#122ea8", margin: "5px" }} to="/degen/degen">
                  <u>DEGEN</u>
                </Link>
              </div>
            </div>
          </>
        ) : (
          <>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ color: "#053eff", margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#053eff", margin: "5px" }} to="/crypto">
                  <u>Crypto</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "purple", margin: "5px" }} to="/ai">
                  <u>AI</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "green", margin: "5px" }} to="/memecoins">
                  <u>Memecoins</u>
                </Link>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "red", margin: "5px" }} to="/depin">
                  <u>DePIN</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#d1d10a", margin: "5px" }} to="/nft">
                  <u>NFT</u>
                </Link>
              </div>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "orange", margin: "5px" }} to="/desci">
                  <u>DeSci</u>
                </Link>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "row", justifyContent: "center" }}>
              <div style={{ margin: "5px", marginLeft: "0px" }}>
                <Link style={{ color: "#000000", margin: "5px" }} to="/film">
                  <u>Film</u>
                </Link>
              </div>
              <div
                style={{
                  margin: "5px",
                  marginLeft: "0px",
                  justifyContent: "center",
                  display: "flex",
                }}
              >
                <Link style={{ color: "green", margin: "5px" }} to="/gaming">
                  <u>Gaming</u>
                </Link>
              </div>
            </div>
          </>
        )}
      </div>

      {rightIsHomeSmiley ? (
        <Link
          to="/"
          style={hubFlankLinkStyle(hub)}
          aria-label={CLASSIC_HOME_ARIA}
        >
          <span aria-hidden>🙂</span>
          <span aria-hidden>{">"}</span>
        </Link>
      ) : (
        <Link
          to="/degen"
          style={hubFlankLinkStyle(hub)}
          aria-label="Open Degen hub"
        >
          <ClassicEmoji src={CLASSIC_DEVIL_EMOJI} fallback="😈" alt="devil emoji" />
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
    variant === "image"
      ? hub === "denizen"
        ? hubLogoSlotDenizenStyle
        : hubLogoSlotImageStyle
      : hubLogoSlotMainStyle;
  /** Denizen / Degen hub menus: slightly smaller than main `36px` classic scale. */
  const hubBodyFontSize = hub === "main" ? "36px" : "33px";
  const navMarginTop = variant === "image" && hub === "denizen" ? "0px" : "4px";

  return (
    <div
      style={{
        display: "table",
        position: "absolute",
        top: 0,
        left: 0,
        height: "100%",
        width: "100%",
      }}
    >
      <div
        style={{
          display: "table-cell",
          verticalAlign: "middle",
        }}
      >
        <div
          style={{
            fontSize: hubBodyFontSize,
            marginLeft: "auto",
            marginRight: "auto",
            fontFamily: "auto",
            maxWidth: "100%",
          }}
        >
          <div aria-label="Top News logo" style={logoSlotStyle}>
            {logo}
          </div>
          <HubCategoryNavigation hub={hub} navMarginTop={navMarginTop} />
        </div>
      </div>
    </div>
  );
}
