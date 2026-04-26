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

function SideImageAd({ href, src, alt }: { href: string; src: string; alt: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener sponsored"
      style={{
        display: "block",
        borderRadius: "8px",
        overflow: "hidden",
        border: "1px solid rgba(121, 110, 176, 0.62)",
        height: `${SLOT_HEIGHT_PX}px`,
        background: "rgba(8, 8, 20, 0.98)",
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

export default function PanoramaFilmReelAd({
  placementId: _placementId = "catalog-topnews-network-display-300x250",
  publisherId: _publisherId = "pub_topnews_network",
}: PanoramaFilmReelAdProps) {
  return (
    <div
      style={{
        position: "relative",
        left: "50%",
        right: "50%",
        width: "100vw",
        marginLeft: "-50vw",
        marginRight: "-50vw",
        marginTop: "8px",
        marginBottom: "8px",
        overflowX: "auto",
        borderTop: "8px solid #181142",
        borderBottom: "8px solid #181142",
        padding: "6px 8px",
        boxSizing: "border-box",
        background:
          "radial-gradient(circle at 6px 6px, rgba(0, 0, 0, 0.9) 4px, transparent 4.7px) 0 0 / 28px 28px repeat-x, radial-gradient(circle at 6px calc(100% - 6px), rgba(0, 0, 0, 0.9) 4px, transparent 4.7px) 0 100% / 28px 28px repeat-x, linear-gradient(180deg, rgba(22, 14, 62, 0.99), rgba(8, 5, 28, 0.99))",
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(5, minmax(190px, 1fr))",
          minWidth: "980px",
          gap: "8px",
          alignItems: "stretch",
        }}
      >
        <SideBanner
          href="https://topnews.network/crypto"
          label="LEDGER"
          headline="Keep your crypto secure, everywhere."
          cta="Shop now"
          accent="linear-gradient(90deg, #4a4f63, #2a2f3f)"
        />
        <SideBanner
          href="https://topnews.network/crypto"
          label="COINBASE"
          headline="The most trusted way to crypto"
          cta="Get started"
          accent="linear-gradient(90deg, #1d84ff, #4b63ff)"
        />
        <SideBanner
          href="https://topnews.network/crypto"
          label="NEXO"
          headline="Earn up to 16% on your crypto"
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
