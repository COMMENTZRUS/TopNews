import React, { useEffect, useMemo, useState } from "react";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import { isAbortError } from "../../lib/apiClient";
import {
  buildSafeSolscanTxUrl,
  isValidSolanaTxSig,
  safeArweaveUrl,
} from "../../lib/commentProtocol/constants";
import { cpMoneyFetch } from "../../lib/commentProtocol/l1Money";
import { collectLinkedWallets } from "../../lib/walletNormalize";

const PASSPORT_BASE =
  (import.meta.env.VITE_COMMENT_PROTOCOL_URL as string | undefined)?.trim().replace(/\/+$/, "") ||
  "https://commentprotocol.com";

const SOLANA_ADDR_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface ReputationSnapshotPayload {
  epochDate: string;
  reputationRoot: string;
  leafCount: number;
  solanaTxSig: string | null;
  arweaveTxId: string | null;
  arweaveUrl: string | null;
  onChainSnapshotPda: string | null;
  status?: string;
}

export interface WalletProofEntrySummary {
  walletAddress: string;
  leafIndex: number;
  proofLength: number;
  reputationMicroUsdc?: string;
}

// eslint-disable-next-line react-refresh/only-export-components
export function safeSolscanTxHref(txSig?: string | null): string | null {
  const clean = typeof txSig === "string" ? txSig.trim() : "";
  if (!clean || !isValidSolanaTxSig(clean)) return null;
  return buildSafeSolscanTxUrl(clean);
}

// eslint-disable-next-line react-refresh/only-export-components
export function buildPassportProofHref(walletAddress?: string | null): string | null {
  const clean = typeof walletAddress === "string" ? walletAddress.trim() : "";
  if (!clean || !SOLANA_ADDR_RE.test(clean)) return null;
  return `${PASSPORT_BASE}/passport/${encodeURIComponent(clean)}`;
}

// eslint-disable-next-line react-refresh/only-export-components
export function truncateRoot(root: string, head = 10, tail = 8): string {
  const clean = root.trim();
  if (clean.length <= head + tail + 1) return clean;
  return `${clean.slice(0, head)}…${clean.slice(-tail)}`;
}

function parseSnapshot(raw: unknown): ReputationSnapshotPayload | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const epochDate = typeof rec.epochDate === "string" ? rec.epochDate.trim() : "";
  const reputationRoot =
    typeof rec.reputationRoot === "string"
      ? rec.reputationRoot.trim()
      : typeof rec.merkleRoot === "string"
        ? rec.merkleRoot.trim()
        : "";
  if (!epochDate || !reputationRoot) return null;
  return {
    epochDate,
    reputationRoot,
    leafCount: typeof rec.leafCount === "number" && Number.isFinite(rec.leafCount) ? rec.leafCount : 0,
    solanaTxSig: typeof rec.solanaTxSig === "string" ? rec.solanaTxSig.trim() || null : null,
    arweaveTxId: typeof rec.arweaveTxId === "string" ? rec.arweaveTxId.trim() || null : null,
    arweaveUrl: typeof rec.arweaveUrl === "string" ? rec.arweaveUrl.trim() || null : null,
    onChainSnapshotPda:
      typeof rec.onChainSnapshotPda === "string" ? rec.onChainSnapshotPda.trim() || null : null,
    status: typeof rec.status === "string" ? rec.status.trim() : undefined,
  };
}

export const ReputationSnapshotBanner: React.FC<{
  walletAddress?: string | null;
  style?: React.CSSProperties;
}> = ({ walletAddress, style }) => {
  const { user } = usePrivy();
  const { wallets } = useWallets();

  const resolvedSolanaWallet = useMemo(() => {
    const explicit = (walletAddress || "").trim();
    if (explicit && SOLANA_ADDR_RE.test(explicit)) return explicit;
    const linked = collectLinkedWallets(user, wallets);
    const sol = linked.find((w) => w.chainType === "solana" && SOLANA_ADDR_RE.test(w.address));
    return sol?.address ?? null;
  }, [walletAddress, user, wallets]);

  const [snapshot, setSnapshot] = useState<ReputationSnapshotPayload | null>(null);
  const [walletProof, setWalletProof] = useState<WalletProofEntrySummary | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await cpMoneyFetch("/api/v1/reputation/snapshots/latest", {
          signal: controller.signal,
        });
        if (!res.ok || controller.signal.aborted) return;
        const json = (await res.json().catch(() => null)) as {
          snapshot?: unknown;
        } | null;
        if (controller.signal.aborted) return;
        const parsed = parseSnapshot(json?.snapshot ?? json);
        setSnapshot(parsed);
      } catch (err) {
        if (isAbortError(err)) return;
      }
    })();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setWalletProof(null);
    if (!resolvedSolanaWallet) {
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await cpMoneyFetch(
          `/api/v1/reputation/${encodeURIComponent(resolvedSolanaWallet)}/proof`,
          { signal: controller.signal },
        );
        if (!res.ok || controller.signal.aborted) {
          if (!controller.signal.aborted) setWalletProof(null);
          return;
        }
        const json = (await res.json().catch(() => null)) as {
          snapshot?: unknown;
          entry?: {
            walletAddress?: string;
            leafIndex?: number;
            merkleProof?: unknown[];
            reputationMicroUsdc?: string;
          } | null;
        } | null;
        if (controller.signal.aborted) return;
        if (json?.snapshot) {
          const parsedSnap = parseSnapshot(json.snapshot);
          if (parsedSnap) {
            setSnapshot((prev) => prev ?? parsedSnap);
          }
        }
        if (json?.entry && typeof json.entry.walletAddress === "string") {
          setWalletProof({
            walletAddress: json.entry.walletAddress,
            leafIndex:
              typeof json.entry.leafIndex === "number" && Number.isFinite(json.entry.leafIndex)
                ? json.entry.leafIndex
                : 0,
            proofLength: Array.isArray(json.entry.merkleProof) ? json.entry.merkleProof.length : 0,
            reputationMicroUsdc:
              typeof json.entry.reputationMicroUsdc === "string"
                ? json.entry.reputationMicroUsdc
                : undefined,
          });
        } else {
          setWalletProof(null);
        }
      } catch (err) {
        if (isAbortError(err)) return;
        if (!controller.signal.aborted) {
          setWalletProof(null);
        }
      }
    })();
    return () => controller.abort();
  }, [resolvedSolanaWallet]);

  if (!snapshot) return null;

  const solscanHref = safeSolscanTxHref(snapshot.solanaTxSig);
  const arweaveHref = safeArweaveUrl(snapshot.arweaveTxId, snapshot.arweaveUrl);
  const passportHref = buildPassportProofHref(resolvedSolanaWallet);

  return (
    <div
      data-testid="reputation-snapshot-banner"
      style={{
        margin: "0 0 12px",
        padding: "7px 10px",
        backgroundColor: "#f7fafa",
        border: "1px solid #d5dede",
        borderRadius: "4px",
        fontFamily: "Verdana, Geneva, sans-serif",
        fontSize: "10.5px",
        color: "#333",
        lineHeight: 1.5,
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "6px 12px",
        ...style,
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
        <strong style={{ color: "#0d7a4f" }}>✓ On-Chain Reputation Snapshot</strong>
        <span style={{ color: "#555" }}>Epoch {snapshot.epochDate}</span>
        {snapshot.leafCount > 0 && (
          <span style={{ color: "#777" }}>({snapshot.leafCount.toLocaleString()} wallets)</span>
        )}
        <span style={{ color: "#666" }}>
          root:{" "}
          <code
            title={snapshot.reputationRoot}
            style={{
              backgroundColor: "#eef3f3",
              padding: "1px 4px",
              borderRadius: "3px",
              fontSize: "10px",
            }}
          >
            {truncateRoot(snapshot.reputationRoot)}
          </code>
        </span>
        {walletProof && (
          <span
            style={{
              color: "#0d7a4f",
              backgroundColor: "#e6f5ee",
              border: "1px solid #b8e3cd",
              borderRadius: "3px",
              padding: "0 5px",
              fontSize: "10px",
              fontWeight: 600,
            }}
          >
            Your wallet anchored (leaf #{walletProof.leafIndex}, {walletProof.proofLength}-step proof)
          </span>
        )}
      </div>

      <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
        {solscanHref && (
          <a
            href={solscanHref}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#053eff", textDecoration: "underline", fontWeight: 600 }}
          >
            Solscan Tx ↗
          </a>
        )}
        {arweaveHref && (
          <a
            href={arweaveHref}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#053eff", textDecoration: "underline", fontWeight: 600 }}
          >
            Arweave DA ↗
          </a>
        )}
        {passportHref && (
          <a
            href={passportHref}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#0d7a4f", textDecoration: "underline", fontWeight: 700 }}
          >
            Passport Proof ↗
          </a>
        )}
      </div>
    </div>
  );
};

export default ReputationSnapshotBanner;
