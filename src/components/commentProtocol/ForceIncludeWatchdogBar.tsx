import React, { useEffect, useMemo, useState } from "react";
import { Connection, Transaction } from "@solana/web3.js";
import {
  base64ToBytes,
  computeTargetHashAsync,
  detectMissingWatchdogPosts,
  loadWatchdogPosts,
  normalizeUrlTarget,
  removeWatchdogPost,
  type WatchdogPostRecord,
} from "@commentzrus/protocol-sdk/browser";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import {
  ingestForceIncludeTx,
  prepareForceIncludeComment,
  type LegacyComment,
} from "../../lib/commentProtocol/adapter";
import {
  itemThreadTargetUrl,
  type ForceIncludePrepareResponse,
} from "../../lib/commentProtocol/constants";
import { solanaSignTransactionFromWallet } from "../../lib/commentProtocol/wallet";
import {
  confirmSolanaSignatureHttp,
  connectInjectedSolanaProvider,
  getInjectedSolanaProvider,
  getSolanaConnectionConfig,
  getSolanaRpcEndpoint,
} from "../../lib/solanaRpc";
import { selectSolanaWallet } from "../../lib/usdcTransfers";

type Props = {
  pathPrefix: string;
  itemId?: string;
  loadedComments: LegacyComment[];
  threadLoaded: boolean;
  filterIsAll: boolean;
  onIngested: () => void;
};

function collectCommentIds(nodes: LegacyComment[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    if (n._id) out.add(n._id);
    if (Array.isArray(n.replyNodes) && n.replyNodes.length > 0) {
      collectCommentIds(n.replyNodes, out);
    }
  }
  return out;
}

export const ForceIncludeWatchdogBar: React.FC<Props> = ({
  pathPrefix,
  itemId,
  loadedComments,
  threadLoaded,
  filterIsAll,
  onIngested,
}) => {
  const { authenticated, getAccessToken } = usePrivy();
  const { wallets } = useWallets();

  const [targetHashes, setTargetHashes] = useState<string[]>([]);
  const [watchdogPosts, setWatchdogPosts] = useState<WatchdogPostRecord[]>([]);
  const [working, setWorking] = useState(false);
  const [prepared, setPrepared] = useState<ForceIncludePrepareResponse | null>(null);
  const [manualTxSig, setManualTxSig] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ingestedTxSig, setIngestedTxSig] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadWatchdogPosts().then((posts) => {
      if (!cancelled) setWatchdogPosts(posts);
    });
    return () => {
      cancelled = true;
    };
  }, [loadedComments]);

  useEffect(() => {
    if (!itemId) {
      setTargetHashes([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const target = itemThreadTargetUrl(pathPrefix, itemId);
      const primaryHash = await computeTargetHashAsync(target.type, target.id);
      const hashes = [primaryHash];
      if (target.id.includes("://topnews.network")) {
        const legacyUrl = normalizeUrlTarget(`https://toptop.network${pathPrefix}/item/${itemId}`);
        const legacyHash = await computeTargetHashAsync("url", legacyUrl);
        hashes.push(legacyHash);
      }
      if (!cancelled) setTargetHashes(hashes);
    })();
    return () => {
      cancelled = true;
    };
  }, [pathPrefix, itemId]);

  const missingPosts = useMemo(() => {
    if (!threadLoaded || !filterIsAll || targetHashes.length === 0 || watchdogPosts.length === 0) {
      return [];
    }
    const targetSet = new Set(targetHashes);
    const loadedIds = collectCommentIds(loadedComments);
    return detectMissingWatchdogPosts(
      watchdogPosts.filter((rec) => targetSet.has(rec.targetHash)),
      loadedIds,
      { gracePeriodMs: 0 },
    );
  }, [threadLoaded, filterIsAll, targetHashes, watchdogPosts, loadedComments]);

  if (missingPosts.length === 0 && !ingestedTxSig) {
    return null;
  }

  const activeRecord = missingPosts[0] ?? null;

  const handleForceInclude = async (record: WatchdogPostRecord) => {
    if (working) return;
    setWorking(true);
    setErrorMsg(null);
    setStatusMsg("Preparing compact Solana SPL Memo v2 payload...");
    try {
      const privyWallet = selectSolanaWallet(wallets);
      const privySigner = solanaSignTransactionFromWallet(privyWallet);
      const injected = !privySigner ? getInjectedSolanaProvider() : null;

      let feePayer: string | null =
        privyWallet?.address || privyWallet?.walletAddress || null;
      if (!feePayer && injected) {
        feePayer = await connectInjectedSolanaProvider(injected.provider, true).catch(() => null);
      }

      const prep = await prepareForceIncludeComment({
        comment: record.signedComment,
        feePayer,
      });
      setPrepared(prep);

      // Attempt direct 1-click broadcast if we have an unsigned tx and a Solana wallet signer.
      if (prep.unsignedTxBase64 && (privySigner || injected)) {
        try {
          setStatusMsg("Sign the Solana Memo transaction in your wallet...");
          const tx = Transaction.from(base64ToBytes(prep.unsignedTxBase64));
          const token = authenticated ? await getAccessToken().catch(() => null) : null;
          const connection = new Connection(
            getSolanaRpcEndpoint(),
            getSolanaConnectionConfig(token),
          );

          let txSig = "";
          if (privySigner) {
            const signedTx = await privySigner(tx);
            txSig = await connection.sendRawTransaction(signedTx.serialize(), {
              skipPreflight: false,
            });
          } else if (injected) {
            if (!feePayer) {
              await connectInjectedSolanaProvider(injected.provider, false);
            }
            if (injected.provider.signAndSendTransaction) {
              const sent = await injected.provider.signAndSendTransaction(tx);
              txSig = typeof sent === "string" ? sent : sent.signature;
            } else if (injected.provider.signTransaction) {
              const signedTx = await injected.provider.signTransaction(tx);
              txSig = await connection.sendRawTransaction(signedTx.serialize(), {
                skipPreflight: false,
              });
            }
          }

          if (txSig) {
            setStatusMsg("Confirming Solana L1 transaction...");
            await confirmSolanaSignatureHttp(connection, txSig, "confirmed");
            setStatusMsg("Ingesting force-included comment from Solana L1...");
            await ingestForceIncludeTx(txSig);
            const remaining = await removeWatchdogPost(record.id);
            setWatchdogPosts(remaining);
            setPrepared(null);
            setIngestedTxSig(txSig);
            setStatusMsg(null);
            onIngested();
            return;
          }
        } catch (walletErr) {
          setErrorMsg(
            walletErr instanceof Error
              ? `Wallet broadcast skipped: ${walletErr.message}. You can still broadcast the memo below and paste the TX signature.`
              : "Wallet broadcast skipped. You can broadcast the memo below and paste the TX signature.",
          );
          setStatusMsg(null);
          return;
        }
      }

      const inboxPreview = prep.inboxAddress ? `${prep.inboxAddress.slice(0, 8)}…` : "configured inbox";
      setStatusMsg(
        `Prepared ${prep.memoBytes}B SPL Memo payload. Broadcast to Solana with inbox key ${inboxPreview} and paste the TX signature below to ingest.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to prepare force-include payload.");
      setStatusMsg(null);
    } finally {
      setWorking(false);
    }
  };

  const handleManualIngest = async () => {
    const sig = manualTxSig.trim();
    if (!sig || working) return;
    setWorking(true);
    setErrorMsg(null);
    setStatusMsg("Verifying Solana L1 transaction and ingesting...");
    try {
      await ingestForceIncludeTx(sig);
      if (activeRecord) {
        const remaining = await removeWatchdogPost(activeRecord.id);
        setWatchdogPosts(remaining);
      } else {
        setWatchdogPosts(await loadWatchdogPosts());
      }
      setPrepared(null);
      setManualTxSig("");
      setIngestedTxSig(sig);
      setStatusMsg(null);
      onIngested();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to ingest force-include TX.");
      setStatusMsg(null);
    } finally {
      setWorking(false);
    }
  };

  return (
    <div
      style={{
        fontSize: "11px",
        color: "#6b4400",
        backgroundColor: "#fffbeb",
        border: "1px solid #f5d08a",
        borderRadius: "4px",
        padding: "6px 10px",
        marginBottom: "10px",
        marginLeft: "4px",
        maxWidth: "740px",
        fontFamily: "Verdana, Geneva, sans-serif",
      }}
    >
      {ingestedTxSig ? (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <span style={{ color: "#15803d", fontWeight: 600 }}>
            ✓ Force-included on Solana L1
          </span>
          <a
            href={`https://solscan.io/tx/${encodeURIComponent(ingestedTxSig)}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#053eff", textDecoration: "underline" }}
          >
            View TX on Solscan ↗
          </a>
          <button
            type="button"
            onClick={() => setIngestedTxSig(null)}
            style={{
              background: "none",
              border: "none",
              color: "#828282",
              fontSize: "10px",
              cursor: "pointer",
              padding: 0,
            }}
          >
            dismiss
          </button>
        </div>
      ) : activeRecord ? (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span>
              ⚠ Watchdog: {missingPosts.length} of your recent signed{" "}
              {missingPosts.length === 1 ? "comment" : "comments"} not shown by indexer.
            </span>
            <button
              type="button"
              disabled={working}
              onClick={() => void handleForceInclude(activeRecord)}
              style={{
                fontSize: "10.5px",
                padding: "2px 8px",
                backgroundColor: "#ffffff",
                border: "1px solid #d97706",
                borderRadius: "3px",
                color: "#92400e",
                fontWeight: 600,
                cursor: working ? "wait" : "pointer",
              }}
            >
              {working ? "Working..." : "Force-Include on Solana"}
            </button>
            <button
              type="button"
              onClick={() => {
                void removeWatchdogPost(activeRecord.id).then(setWatchdogPosts);
              }}
              style={{
                background: "none",
                border: "none",
                color: "#828282",
                fontSize: "10px",
                cursor: "pointer",
                padding: 0,
                textDecoration: "underline",
              }}
            >
              dismiss
            </button>
          </div>
          {statusMsg ? (
            <div style={{ marginTop: "4px", color: "#555" }}>{statusMsg}</div>
          ) : null}
          {errorMsg ? (
            <div style={{ marginTop: "4px", color: "#b91c1c" }}>{errorMsg}</div>
          ) : null}
          {prepared ? (
            <div
              style={{
                marginTop: "6px",
                paddingTop: "6px",
                borderTop: "1px solid #f5d08a",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <div style={{ fontSize: "10px", color: "#555" }}>
                SPL Memo v2 ({prepared.memoBytes}B / 566B max) · Inbox:{" "}
                <code>{prepared.inboxAddress}</code>
              </div>
              <code
                style={{
                  display: "block",
                  backgroundColor: "#ffffff",
                  border: "1px solid #e5e7eb",
                  padding: "4px 6px",
                  fontSize: "10px",
                  wordBreak: "break-all",
                  color: "#111",
                }}
              >
                {prepared.memoText}
              </code>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "2px" }}>
                <input
                  type="text"
                  value={manualTxSig}
                  onChange={(e) => setManualTxSig(e.target.value)}
                  placeholder="Paste confirmed Solana TX signature to ingest"
                  style={{ flex: 1, fontSize: "11px", padding: "3px 6px" }}
                />
                <button
                  type="button"
                  disabled={working || !manualTxSig.trim()}
                  onClick={() => void handleManualIngest()}
                  style={{ fontSize: "10.5px", padding: "3px 8px", cursor: "pointer" }}
                >
                  Ingest TX
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
};
