import { useEffect, useRef, useState } from "react";

const MOBILE_VERIFY_URL =
  "https://topnews.network/profile?verifyHuman=1#humanity-verification";

const MOBILE_VERIFY_QR_PATH =
  "M1 1.5h7m2 0h2m1 0h2m2 0h1m1 0h1m1 0h2m2 0h2m2 0h1m1 0h7M1 2.5h1m5 0h1m8 0h1m3 0h1m1 0h1m2 0h4m2 0h1m5 0h1M1 3.5h1m1 0h3m1 0h1m1 0h1m1 0h1m2 0h1m1 0h1m3 0h3m1 0h1m6 0h1m1 0h3m1 0h1M1 4.5h1m1 0h3m1 0h1m1 0h1m1 0h1m3 0h2m1 0h1m1 0h1m2 0h2m1 0h3m2 0h1m1 0h3m1 0h1M1 5.5h1m1 0h3m1 0h1m1 0h2m1 0h4m1 0h1m2 0h2m1 0h2m1 0h1m4 0h1m1 0h3m1 0h1M1 6.5h1m5 0h1m1 0h3m4 0h1m2 0h1m3 0h1m4 0h2m1 0h1m5 0h1M1 7.5h7m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h1m1 0h7M9 8.5h1m4 0h4m2 0h2m2 0h1m2 0h1M1 9.5h1m1 0h5m2 0h3m1 0h1m4 0h1m1 0h9m1 0h5M2 10.5h4m3 0h4m1 0h4m4 0h1m1 0h1m1 0h1m2 0h1m2 0h1m1 0h1m1 0h1M1 11.5h7m1 0h4m5 0h2m1 0h1m4 0h6m1 0h1m2 0h2M2 12.5h2m1 0h1m2 0h1m3 0h3m2 0h1m1 0h1m2 0h1m1 0h1m3 0h2m1 0h4m2 0h1M2 13.5h1m1 0h2m1 0h1m3 0h1m2 0h1m3 0h1m2 0h1m1 0h15M3 14.5h4m3 0h2m1 0h1m3 0h6m1 0h2m3 0h1m2 0h1m3 0h1M4 15.5h1m2 0h2m1 0h4m2 0h3m2 0h2m3 0h4m2 0h3m2 0h1M1 16.5h2m1 0h3m1 0h1m1 0h1m1 0h1m1 0h12m3 0h5m2 0h2M3 17.5h2m2 0h8m2 0h1m2 0h1m1 0h1m1 0h5m1 0h2m1 0h1m1 0h2M2 18.5h2m9 0h1m1 0h2m1 0h2m1 0h1m1 0h2m4 0h2m1 0h1m1 0h1m1 0h1M1 19.5h1m2 0h1m2 0h1m1 0h1m2 0h3m1 0h2m1 0h2m2 0h1m3 0h2m1 0h1m1 0h1m2 0h3M1 20.5h1m1 0h2m3 0h1m1 0h2m1 0h1m2 0h1m3 0h4m1 0h1m1 0h1m1 0h2m6 0h1M1 21.5h4m1 0h6m1 0h1m1 0h2m1 0h1m1 0h2m1 0h9m1 0h3M1 22.5h6m2 0h2m2 0h1m1 0h1m1 0h1m1 0h2m3 0h1m1 0h2m1 0h2m3 0h1m1 0h1M1 23.5h2m3 0h4m1 0h1m2 0h4m1 0h1m1 0h1m1 0h1m1 0h1m2 0h7m2 0h1M1 24.5h3m1 0h2m3 0h1m1 0h6m3 0h1m2 0h2m1 0h3m1 0h3M1 25.5h3m2 0h3m1 0h2m2 0h1m1 0h1m2 0h1m1 0h3m1 0h7m1 0h1m1 0h2M1 26.5h2m3 0h1m1 0h2m1 0h2m3 0h2m4 0h1m1 0h1m4 0h2m1 0h1m1 0h2M1 27.5h1m4 0h2m3 0h1m1 0h3m2 0h1m2 0h1m1 0h1m1 0h1m1 0h3m1 0h2m1 0h1m1 0h2M1 28.5h1m1 0h3m2 0h1m1 0h2m2 0h1m2 0h1m1 0h1m2 0h1m5 0h2m1 0h3m2 0h1M1 29.5h1m1 0h3m1 0h3m2 0h1m2 0h1m1 0h2m4 0h1m2 0h2m1 0h5m1 0h1m1 0h1M9 30.5h2m1 0h2m1 0h1m1 0h2m1 0h3m1 0h1m2 0h3m3 0h2M1 31.5h7m4 0h2m2 0h1m1 0h1m3 0h1m3 0h1m2 0h1m1 0h1m1 0h1m1 0h3M1 32.5h1m5 0h1m1 0h3m2 0h1m1 0h1m1 0h2m1 0h4m2 0h1m1 0h1m3 0h2m1 0h2M1 33.5h1m1 0h3m1 0h1m1 0h3m1 0h1m1 0h1m1 0h1m2 0h1m1 0h1m1 0h1m1 0h8m1 0h1m1 0h1M1 34.5h1m1 0h3m1 0h1m1 0h6m1 0h1m1 0h2m1 0h1m1 0h2m3 0h4m1 0h1m3 0h1M1 35.5h1m1 0h3m1 0h1m1 0h1m2 0h2m2 0h2m1 0h2m1 0h1m3 0h2m1 0h1m6 0h2M1 36.5h1m5 0h1m2 0h3m2 0h2m3 0h4m1 0h1m1 0h3m3 0h1m3 0h1M1 37.5h7m1 0h1m1 0h2m2 0h2m3 0h1m2 0h1m1 0h4m1 0h2m1 0h5";

export function HumanityMobileQrPanel({
  onCheckStatus,
  checking = false,
}: {
  onCheckStatus?: () => void;
  checking?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MOBILE_VERIFY_URL);
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        copiedTimerRef.current = null;
        setCopied(false);
      }, 2000);
    } catch {
      /* clipboard may be blocked in insecure contexts */
    }
  };

  return (
    <div
      style={{
        marginTop: "10px",
        padding: "10px 12px",
        backgroundColor: "#f8fbfb",
        border: "1px solid #d5dede",
        borderRadius: "5px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "12px",
        fontSize: "11px",
        color: "#333",
      }}
    >
      <div
        style={{
          padding: "5px",
          backgroundColor: "#ffffff",
          border: "1px solid #cfd8d8",
          borderRadius: "4px",
          lineHeight: 0,
          flexShrink: 0,
        }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 39 39"
          width="116"
          height="116"
          shapeRendering="crispEdges"
          role="img"
          aria-label="QR code to open Humanity Protocol hand scan verification on your phone"
        >
          <path fill="#ffffff" d="M0 0h39v39H0z" />
          <path stroke="#000000" d={MOBILE_VERIFY_QR_PATH} />
        </svg>
      </div>

      <div style={{ flex: "1 1 220px", lineHeight: 1.45 }}>
        <div style={{ fontWeight: 700, color: "#111", marginBottom: "4px" }}>
          📱 Scan with your phone camera
        </div>
        <ol style={{ margin: "0 0 8px 16px", padding: 0 }}>
          <li>Scan this QR code on your phone to open your TopNews Profile.</li>
          <li>
            Sign into the same account and tap <strong>🖐️ Verify Hand Scan</strong>.
          </li>
          <li>
            Finish your palm scan in the Humanity app — this page updates automatically once verified.
          </li>
        </ol>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          <button
            type="button"
            onClick={() => void handleCopy()}
            style={{
              padding: "3px 8px",
              fontSize: "10.5px",
              backgroundColor: "#ffffff",
              color: "#222",
              border: "1px solid #cfd8d8",
              borderRadius: "3px",
              cursor: "pointer",
              fontFamily: "Verdana, Geneva, sans-serif",
            }}
          >
            {copied ? "✓ Link Copied" : "Copy Mobile Link"}
          </button>
          {onCheckStatus ? (
            <button
              type="button"
              disabled={checking}
              onClick={onCheckStatus}
              style={{
                padding: "3px 8px",
                fontSize: "10.5px",
                backgroundColor: "#eef3ff",
                color: "#053eff",
                border: "1px solid #c9dafd",
                borderRadius: "3px",
                cursor: checking ? "wait" : "pointer",
                fontWeight: 700,
                fontFamily: "Verdana, Geneva, sans-serif",
              }}
            >
              {checking ? "Checking..." : "↻ I Finished on Phone"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
