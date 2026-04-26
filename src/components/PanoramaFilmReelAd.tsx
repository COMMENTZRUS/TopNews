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

type PanoramaFilmReelAdProps = {
  placementId?: string;
  publisherId?: string;
};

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
        width: "100vw",
        marginLeft: "calc(50% - 50vw)",
        marginRight: "calc(50% - 50vw)",
        marginTop: "12px",
        marginBottom: "10px",
        overflowX: "auto",
        borderTop: "12px solid #15103a",
        borderBottom: "12px solid #15103a",
        padding: "14px 16px",
        background:
          "radial-gradient(circle at 8px 8px, rgba(0, 0, 0, 0.8) 5px, transparent 6px) 0 0 / 38px 38px repeat-x, radial-gradient(circle at 8px calc(100% - 8px), rgba(0, 0, 0, 0.8) 5px, transparent 6px) 0 100% / 38px 38px repeat-x, linear-gradient(180deg, rgba(15, 9, 45, 0.98), rgba(6, 4, 24, 0.98))",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(300px, 1fr) minmax(460px, 1.55fr) minmax(300px, 1fr)",
          minWidth: "1220px",
          gap: "14px",
          alignItems: "stretch",
        }}
      >
        <a
          href="https://topnews.network/denizen"
          target="_blank"
          rel="noreferrer noopener sponsored"
          style={{
            display: "flex",
            borderRadius: "10px",
            overflow: "hidden",
            border: "1px solid rgba(171, 150, 229, 0.42)",
            minHeight: "250px",
            background: "rgba(14, 8, 44, 0.92)",
          }}
        >
          <img
            src="https://panoramaprotocol.com/demo/topnews-denizen.png"
            alt="Sponsored crypto from Denizen"
            style={{ width: "100%", objectFit: "contain", background: "#ffffff", padding: "8px" }}
            loading="lazy"
            decoding="async"
          />
        </a>
        <div
          style={{
            border: "1px solid rgba(171, 150, 229, 0.42)",
            borderRadius: "10px",
            background: "rgba(14, 8, 44, 0.92)",
            minHeight: "290px",
            padding: "10px",
          }}
        >
          <div id={mountId} data-panorama-root="" />
        </div>
        <a
          href="https://topnews.network/degen"
          target="_blank"
          rel="noreferrer noopener sponsored"
          style={{
            display: "flex",
            borderRadius: "10px",
            overflow: "hidden",
            border: "1px solid rgba(171, 150, 229, 0.42)",
            minHeight: "250px",
            background: "rgba(14, 8, 44, 0.92)",
          }}
        >
          <img
            src="https://panoramaprotocol.com/demo/topnews-degen.png"
            alt="Sponsored crypto from Degen"
            style={{ width: "100%", objectFit: "cover" }}
            loading="lazy"
            decoding="async"
          />
        </a>
      </div>
      <style>{`
        #${mountId} .panorama-ad-slot { max-width: none !important; margin: 0 !important; }
        #${mountId} .panorama-ad-inner { border-radius: 10px !important; min-height: 250px !important; }
        #${mountId} .panorama-ad-body { padding: 26px 12px 12px !important; min-height: 210px !important; }
        #${mountId} .panorama-ad-body img { width: 100% !important; max-width: 100% !important; border-radius: 8px !important; }
      `}</style>
      <div ref={scriptAnchorRef} aria-hidden style={{ display: "none" }} />
    </div>
  );
}
