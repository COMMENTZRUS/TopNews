import { useEffect, useState } from "react";
import { computeTargetHashAsync } from "@commentzrus/protocol-sdk/browser";
import { isPrivateHeadlineBoard } from "../../lib/commentProtocol/adapter";
import {
  TOPNEWS_APP_ID,
  getActiveReadProtocolBaseUrl,
  itemThreadTargetUrl,
  sdkItemThreadTargetUrl,
} from "../../lib/commentProtocol/constants";

type Intel = {
  trustScore?: number;
  commentCount?: number;
  verifiedHumanCount?: number;
  botRisk?: string;
  summary?: string | null;
  topCommunityNote?: string | null;
};

type Props = {
  pathPrefix: string;
  itemId: string;
  inline?: boolean;
};

async function fetchIntelligenceForHash(
  base: string,
  hash: string,
  signal: AbortSignal,
): Promise<Intel | null> {
  const res = await fetch(
    `${base}/api/v1/target/${encodeURIComponent(hash)}/intelligence?appId=${encodeURIComponent(TOPNEWS_APP_ID)}`,
    { signal, cache: "no-store" },
  );
  if (!res.ok || signal.aborted) return null;
  return (await res.json()) as Intel;
}

export function ThreadIntelligenceBar({ pathPrefix, itemId, inline = false }: Props) {
  const [intel, setIntel] = useState<Intel | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
    setIntel(null);
    if (!itemId || isPrivateHeadlineBoard(null, pathPrefix)) return;
    const controller = new AbortController();
    const target = itemThreadTargetUrl(pathPrefix, itemId);
    void (async () => {
      try {
        const base = getActiveReadProtocolBaseUrl();
        const primaryHash = await computeTargetHashAsync(target.type, target.id);
        if (controller.signal.aborted) return;

        let next = await fetchIntelligenceForHash(base, primaryHash, controller.signal);

        // H8: If primary topnews.network thread has 0 comments, check legacy toptop.network hash.
        if (
          (!next || (next.commentCount ?? 0) === 0) &&
          target.id.includes("://topnews.network") &&
          !controller.signal.aborted
        ) {
          const legacyTarget = sdkItemThreadTargetUrl("https://toptop.network", pathPrefix, itemId);
          const legacyHash = await computeTargetHashAsync(legacyTarget.type, legacyTarget.id);
          if (!controller.signal.aborted && legacyHash !== primaryHash) {
            const legacyIntel = await fetchIntelligenceForHash(
              base,
              legacyHash,
              controller.signal,
            ).catch(() => null);
            if (legacyIntel && (legacyIntel.commentCount ?? 0) > 0) {
              next = legacyIntel;
            }
          }
        }

        if (!controller.signal.aborted && next) setIntel(next);
      } catch {
        /* optional or aborted */
      }
    })();
    return () => controller.abort();
  }, [pathPrefix, itemId]);

  if (!intel || (intel.commentCount ?? 0) === 0) return null;

  const commentCount = intel.commentCount ?? 0;
  const verifiedHumanCount = intel.verifiedHumanCount ?? 0;

  const toggleButton = (
    <button
      type="button"
      onClick={() => setExpanded((v) => !v)}
      aria-expanded={expanded}
      style={{
        background: "none",
        border: "none",
        padding: 0,
        margin: 0,
        cursor: "pointer",
        fontSize: 11,
        fontFamily: "inherit",
        fontWeight: expanded ? "bold" : "normal",
        color: expanded ? "#000" : "#828282",
      }}
    >
      {expanded ? "▾" : "▸"} Thread trust
      {intel.trustScore != null ? ` (${intel.trustScore})` : ""}
    </button>
  );

  const detailsBox = expanded ? (
    <div
      style={{
        marginTop: 6,
        padding: "6px 8px",
        background: "#fafafa",
        borderRadius: 4,
        lineHeight: 1.45,
        maxWidth: 640,
      }}
    >
      Trust {intel.trustScore ?? "—"} · {commentCount}{" "}
      {commentCount === 1 ? "comment" : "comments"} · {verifiedHumanCount}{" "}
      {verifiedHumanCount === 1 ? "verified human" : "verified humans"} · bot risk{" "}
      {intel.botRisk ?? "—"}
      {intel.summary ? (
        <>
          {" "}
          — <span style={{ color: "#555" }}>{intel.summary}</span>
        </>
      ) : null}
      {intel.topCommunityNote ? (
        <div style={{ marginTop: 4, fontStyle: "italic" }}>
          Note: {intel.topCommunityNote.slice(0, 160)}
          {intel.topCommunityNote.length > 160 ? "…" : ""}
        </div>
      ) : null}
    </div>
  ) : null;

  if (inline) {
    return (
      <>
        {" · "}
        {toggleButton}
        {detailsBox}
      </>
    );
  }

  return (
    <div
      className="cp-intel-bar"
      style={{
        fontSize: 11,
        color: "#828282",
        margin: "2px 0 6px 4px",
        maxWidth: 640,
      }}
    >
      {toggleButton}
      {detailsBox}
    </div>
  );
}
