import { useEffect, useState } from "react";
import { getCommentProtocolApiBase } from "../../lib/commentProtocol/constants";
import { computeTargetHash, itemThreadTargetUrl } from "../../lib/commentProtocol/target";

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
};

export function ThreadIntelligenceBar({ pathPrefix, itemId }: Props) {
  const [intel, setIntel] = useState<Intel | null>(null);

  useEffect(() => {
    if (!itemId) return;
    const target = itemThreadTargetUrl(pathPrefix, itemId);
    void (async () => {
      try {
        const hash = await computeTargetHash(target.type, target.id);
        const base = getCommentProtocolApiBase();
        const res = await fetch(
          `${base}/api/v1/target/${hash}/intelligence?appId=topnews`,
        );
        if (!res.ok) return;
        setIntel((await res.json()) as Intel);
      } catch {
        /* optional */
      }
    })();
  }, [pathPrefix, itemId]);

  if (!intel || (intel.commentCount ?? 0) === 0) return null;

  return (
    <div
      className="cp-intel-bar"
      style={{
        fontSize: 11,
        color: "#828282",
        margin: "4px 0 8px 4px",
        padding: "6px 8px",
        background: "#fafafa",
        borderRadius: 4,
        maxWidth: 640,
      }}
    >
      Trust {intel.trustScore ?? "—"} · {intel.commentCount} comments ·{" "}
      {intel.verifiedHumanCount ?? 0} verified humans · bot risk {intel.botRisk ?? "—"}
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
  );
}
