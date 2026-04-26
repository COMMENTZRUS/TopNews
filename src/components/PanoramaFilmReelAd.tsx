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
        width: "100%",
        maxWidth: "980px",
        margin: "10px auto 6px",
        borderRadius: "14px",
        border: "1px solid rgba(0, 0, 0, 0.08)",
        background:
          "radial-gradient(circle at 50% -20%, rgba(115,95,255,0.18), transparent 52%), #f5f8f8",
        padding: "8px 10px",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: "10px",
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
            border: "1px solid rgba(0, 0, 0, 0.08)",
            minHeight: "120px",
            background: "#0d0d0f",
          }}
        >
          <img
            src="https://panoramaprotocol.com/demo/topnews-denizen.png"
            alt="Sponsored crypto from Denizen"
            style={{ width: "100%", objectFit: "cover" }}
            loading="lazy"
            decoding="async"
          />
        </a>
        <div id={mountId} data-panorama-root="" />
        <a
          href="https://topnews.network/degen"
          target="_blank"
          rel="noreferrer noopener sponsored"
          style={{
            display: "flex",
            borderRadius: "10px",
            overflow: "hidden",
            border: "1px solid rgba(0, 0, 0, 0.08)",
            minHeight: "120px",
            background: "#0d0d0f",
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
      <div ref={scriptAnchorRef} aria-hidden style={{ display: "none" }} />
    </div>
  );
}
