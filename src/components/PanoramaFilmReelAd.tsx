import { useEffect, useMemo, useRef } from "react";

declare global {
  interface Window {
    __PANORAMA_AD__?: {
      apiUrl: string;
      placementId: string;
      publisherId: string;
      assetOrigin?: string;
      correlationId?: string;
      mountId: string;
      consentGranted?: boolean;
    };
  }
}

const MARKET_API_FALLBACK = "https://api.market.commentprotocol.com";
const LOADER_ORIGIN_FALLBACK = "https://panoramaprotocol.com";
const ASSET_ORIGIN_FALLBACK = "https://panoramaprotocol.com";
const SLOT_HEIGHT_PX = 168;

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
        borderRadius: "8px",
        overflow: "hidden",
        border: "1px solid rgba(121, 110, 176, 0.62)",
        height: `${SLOT_HEIGHT_PX}px`,
        background:
          "linear-gradient(145deg, rgba(5, 11, 39, 0.98), rgba(9, 7, 27, 0.98))",
        color: "#eef2ff",
        padding: "9px 10px 8px",
        textDecoration: "none",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
        <strong style={{ fontSize: "12px", letterSpacing: "0.08em" }}>{label}</strong>
        <span
          style={{
            fontSize: "10px",
            color: "#d6dcff",
            border: "1px solid rgba(191, 201, 255, 0.35)",
            borderRadius: "999px",
            padding: "1px 6px",
          }}
        >
          Ad
        </span>
      </div>
      <p style={{ margin: "7px 0 10px", fontSize: "18px", lineHeight: 1.1, fontWeight: 700 }}>
        {headline}
      </p>
      <span
        style={{
          display: "inline-flex",
          width: "fit-content",
          borderRadius: "6px",
          padding: "5px 9px",
          background: accent,
          color: "#fff",
          fontSize: "11px",
          fontWeight: 700,
        }}
      >
        {cta}
      </span>
    </a>
  );
}

export default function PanoramaFilmReelAd({
  placementId = "catalog-topnews-network-display-300x250",
  publisherId = "pub_topnews_network",
}: PanoramaFilmReelAdProps) {
  const mountId = useMemo(
    () => `panorama-filmreel-${Math.random().toString(36).slice(2, 10)}`,
    []
  );
  const scriptAnchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const apiUrl = (
      import.meta.env.NEXT_PUBLIC_PANORAMA_MARKET_API ||
      import.meta.env.VITE_PANORAMA_MARKET_API ||
      MARKET_API_FALLBACK
    ).trim();
    const loaderOrigin = (
      import.meta.env.NEXT_PUBLIC_PANORAMA_LOADER_ORIGIN ||
      import.meta.env.VITE_PANORAMA_LOADER_ORIGIN ||
      LOADER_ORIGIN_FALLBACK
    ).replace(/\/$/, "");
    const assetOrigin = (
      import.meta.env.NEXT_PUBLIC_PANORAMA_ASSET_ORIGIN ||
      import.meta.env.VITE_PANORAMA_ASSET_ORIGIN ||
      ASSET_ORIGIN_FALLBACK
    ).replace(/\/$/, "");

    window.__PANORAMA_AD__ = {
      apiUrl,
      placementId,
      publisherId,
      assetOrigin,
      correlationId:
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `corr_${Date.now()}`,
      mountId,
      consentGranted: true,
    };

    const s = document.createElement("script");
    s.src = `${loaderOrigin}/embed/panorama-display-loader.js`;
    s.async = true;
    scriptAnchorRef.current?.appendChild(s);

    return () => {
      delete window.__PANORAMA_AD__;
      s.remove();
    };
  }, [mountId, placementId, publisherId]);

  return (
    <div
      style={{
        width: "100%",
        marginTop: "8px",
        marginBottom: "8px",
        overflowX: "auto",
        borderTop: "6px solid #1b1447",
        borderBottom: "6px solid #1b1447",
        padding: "6px 8px",
        background:
          "radial-gradient(circle at 5px 5px, rgba(0, 0, 0, 0.8) 3px, transparent 3.8px) 0 0 / 24px 24px repeat-x, radial-gradient(circle at 5px calc(100% - 5px), rgba(0, 0, 0, 0.8) 3px, transparent 3.8px) 0 100% / 24px 24px repeat-x, linear-gradient(180deg, rgba(18, 11, 52, 0.98), rgba(7, 5, 26, 0.98))",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(250px, 1fr))",
          minWidth: "1020px",
          gap: "8px",
          alignItems: "stretch",
        }}
      >
        <SideBanner
          href="https://topnews.network/crypto"
          label="LUMEN"
          headline="High-throughput RPC for builders"
          cta="Get started"
          accent="linear-gradient(90deg, #6d5bff, #7f3cff)"
        />
        <div
          style={{
            border: "1px solid rgba(121, 110, 176, 0.62)",
            borderRadius: "8px",
            background: "rgba(14, 8, 44, 0.92)",
            height: `${SLOT_HEIGHT_PX}px`,
            padding: "0",
            overflow: "hidden",
          }}
        >
          <div id={mountId} data-panorama-root="" />
        </div>
        <SideBanner
          href="https://topnews.network/crypto"
          label="CIRCLE"
          headline="Payments built for the internet"
          cta="Build now"
          accent="linear-gradient(90deg, #1d84ff, #00a9ff)"
        />
        <SideBanner
          href="https://topnews.network/crypto"
          label="LEDGER"
          headline="Secure your digital future"
          cta="Shop now"
          accent="linear-gradient(90deg, #4a4f63, #2a2f3f)"
        />
      </div>
      <style>{`
        #${mountId} .panorama-ad-slot { max-width: none !important; margin: 0 !important; }
        #${mountId} .panorama-ad-inner {
          border-radius: 8px !important;
          height: ${SLOT_HEIGHT_PX}px !important;
          min-height: ${SLOT_HEIGHT_PX}px !important;
          display: flex !important;
          flex-direction: column !important;
          border: 0 !important;
          background: rgba(7, 10, 33, 0.98) !important;
        }
        #${mountId} .panorama-ad-body {
          padding: 20px 8px 6px !important;
          min-height: 0 !important;
          flex: 1 !important;
          display: flex !important;
          align-items: stretch !important;
        }
        #${mountId} .panorama-ad-body > a,
        #${mountId} .panorama-ad-body > span {
          width: 100% !important;
          display: block !important;
        }
        #${mountId} .panorama-ad-body img {
          width: 100% !important;
          height: 100% !important;
          max-width: 100% !important;
          object-fit: cover !important;
          border-radius: 7px !important;
        }
        #${mountId} .panorama-ad-foot {
          padding: 4px 8px !important;
          font-size: 10px !important;
          min-height: 24px !important;
          border-top: 1px solid rgba(255,255,255,0.08) !important;
        }
      `}</style>
      <div ref={scriptAnchorRef} aria-hidden style={{ display: "none" }} />
    </div>
  );
}
