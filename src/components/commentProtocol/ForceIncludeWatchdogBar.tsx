import React, { useEffect, useMemo, useState } from "react";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  DEFAULT_WATCHDOG_GRACE_MS,
  TOPNEWS_APP_ID,
  base64ToBytes,
  buildSafeSolscanTxUrl,
  computeTargetHashAsync,
  detectMissingWatchdogPosts,
  isValidArweaveTxId,
  isValidSolanaTxSig,
  itemThreadTargetUrl as sdkItemThreadTargetUrl,
  loadWatchdogPosts,
  removeWatchdogPost,
  verifyCommentSignatureAsync,
  type WatchdogPostRecord,
} from "@commentzrus/protocol-sdk/browser";
import { usePrivy, useWallets } from "../../assets/providers/authBridge";
import {
  ingestForceIncludeTx,
  prepareForceIncludeComment,
  type LegacyComment,
} from "../../lib/commentProtocol/adapter";
import {
  CANONICAL_FORCE_INCLUDE_INBOX,
  itemThreadTargetUrl,
  type ForceIncludeIngestResponse,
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
import { selectConnectedSolanaFallbackWallet } from "../../hooks/useProtocolCommentSubmit";

export const SPL_MEMO_V2_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const FORCE_INCLUDE_COMPUTE_BUDGET_PROGRAM_ID =
  "ComputeBudget111111111111111111111111111111";
export const MAX_FORCE_INCLUDE_COMPUTE_BUDGET_IX = 2;
export const MAX_FORCE_INCLUDE_CU_LIMIT = 400_000;
export const MAX_FORCE_INCLUDE_CU_PRICE_MICROLAMPORTS = 5_000_000n;
export const MAX_SPL_MEMO_BYTES = 566;
export { CANONICAL_FORCE_INCLUDE_INBOX };
const WATCHDOG_GRACE_MS = DEFAULT_WATCHDOG_GRACE_MS;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function readU32LE(buf: Uint8Array, offset: number): number {
  if (buf.length < offset + 4) {
    throw new Error("Truncated ComputeBudget instruction data");
  }
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

function readU64LE(buf: Uint8Array, offset: number): bigint {
  if (buf.length < offset + 8) {
    throw new Error("Truncated ComputeBudget instruction data");
  }
  let val = 0n;
  for (let i = 7; i >= 0; i--) {
    val = (val << 8n) | BigInt(buf[offset + i]);
  }
  return val;
}

function parseCanonicalPublicKey(raw: string, label: string): PublicKey {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    throw new Error(`Missing ${label} public key`);
  }
  let pk: PublicKey;
  try {
    pk = new PublicKey(trimmed);
  } catch {
    throw new Error(`Invalid ${label} public key`);
  }
  if (pk.toBase58() !== trimmed) {
    throw new Error(`Non-canonical ${label} public key encoding`);
  }
  return pk;
}

/**
 * Strictly validates a Solana Force-Include transaction before wallet signing:
 * - feePayer must equal the connected signer PublicKey
 * - Allowlists ONLY SPL Memo v2 and bounded ComputeBudget (opcodes 2/3, capped limits, max 2)
 * - Requires exactly 1 SPL Memo v2 instruction whose UTF-8 payload matches expectedMemoText
 * - Forbids writable non-feePayer accounts, extra signer accounts beyond feePayer, and unexpected accounts
 */
export function validateForceIncludeTransaction(
  tx: Transaction,
  opts: {
    expectedFeePayer: string;
    expectedMemoText: string;
    expectedInboxAddress?: string | null;
  },
): void {
  const feePayerPk = parseCanonicalPublicKey(opts.expectedFeePayer, "fee payer");
  if (!opts.expectedMemoText || typeof opts.expectedMemoText !== "string") {
    throw new Error("Force-include memo payload is empty");
  }
  const inboxPk =
    opts.expectedInboxAddress && opts.expectedInboxAddress.trim()
      ? parseCanonicalPublicKey(opts.expectedInboxAddress, "inbox")
      : null;

  if (!tx.feePayer || !tx.feePayer.equals(feePayerPk)) {
    throw new Error("Force-include transaction fee payer does not match connected wallet");
  }

  if (
    !tx.instructions ||
    tx.instructions.length === 0 ||
    tx.instructions.length > MAX_FORCE_INCLUDE_COMPUTE_BUDGET_IX + 1
  ) {
    throw new Error("Unexpected instruction count in force-include transaction");
  }

  let computeBudgetCount = 0;
  let seenCuLimit = false;
  let seenCuPrice = false;
  let memoCount = 0;

  for (const ix of tx.instructions) {
    const pid = ix.programId.toBase58();
    if (pid === FORCE_INCLUDE_COMPUTE_BUDGET_PROGRAM_ID) {
      computeBudgetCount += 1;
      if (computeBudgetCount > MAX_FORCE_INCLUDE_COMPUTE_BUDGET_IX) {
        throw new Error("Too many ComputeBudget instructions in force-include transaction");
      }
      if (ix.keys && ix.keys.length > 0) {
        throw new Error("ComputeBudget instruction must not reference accounts");
      }
      if (!ix.data || ix.data.length === 0) {
        throw new Error("Empty ComputeBudget instruction in force-include transaction");
      }
      const opcode = ix.data[0];
      if (opcode === 2) {
        if (seenCuLimit) {
          throw new Error("Duplicate SetComputeUnitLimit instruction in force-include transaction");
        }
        if (ix.data.length !== 5) {
          throw new Error("Invalid SetComputeUnitLimit instruction in force-include transaction");
        }
        const units = readU32LE(ix.data, 1);
        if (units === 0 || units > MAX_FORCE_INCLUDE_CU_LIMIT) {
          throw new Error("Compute unit limit exceeds force-include safety cap");
        }
        seenCuLimit = true;
      } else if (opcode === 3) {
        if (seenCuPrice) {
          throw new Error("Duplicate SetComputeUnitPrice instruction in force-include transaction");
        }
        if (ix.data.length !== 9) {
          throw new Error("Invalid SetComputeUnitPrice instruction in force-include transaction");
        }
        const microLamports = readU64LE(ix.data, 1);
        if (microLamports > MAX_FORCE_INCLUDE_CU_PRICE_MICROLAMPORTS) {
          throw new Error("Priority fee rate exceeds force-include safety cap");
        }
        seenCuPrice = true;
      } else {
        throw new Error(`Disallowed ComputeBudget instruction opcode: ${opcode}`);
      }
      continue;
    }

    if (pid === SPL_MEMO_V2_PROGRAM_ID) {
      memoCount += 1;
      if (memoCount > 1) {
        throw new Error("Force-include transaction must contain exactly one SPL Memo v2 instruction");
      }
      let decodedMemo: string;
      try {
        decodedMemo = utf8Decoder.decode(ix.data);
      } catch {
        throw new Error("SPL Memo v2 instruction payload is not valid UTF-8");
      }
      if (decodedMemo !== opts.expectedMemoText) {
        throw new Error("SPL Memo v2 instruction payload does not match prepared memo text");
      }
      for (const key of ix.keys) {
        const isFeePayer = key.pubkey.equals(feePayerPk);
        const isInbox = inboxPk ? key.pubkey.equals(inboxPk) : false;
        if (!isFeePayer && !isInbox) {
          throw new Error("Unexpected account in SPL Memo v2 instruction");
        }
        if (key.isSigner && !isFeePayer) {
          throw new Error("Unexpected extra signer account in SPL Memo v2 instruction");
        }
        if (key.isWritable && !isFeePayer) {
          throw new Error("Writable non-feePayer account is not permitted in SPL Memo v2 instruction");
        }
      }
      continue;
    }

    throw new Error(`Disallowed program in force-include transaction: ${pid}`);
  }

  if (memoCount !== 1) {
    throw new Error("Force-include transaction must contain exactly one SPL Memo v2 instruction");
  }
}

export function buildClientForceIncludeTransaction(opts: {
  feePayer: string;
  memoText: string;
  inboxAddress?: string | null;
  recentBlockhash: string;
}): Transaction {
  const feePayerPk = parseCanonicalPublicKey(opts.feePayer, "fee payer");
  const inboxPk =
    opts.inboxAddress && opts.inboxAddress.trim()
      ? parseCanonicalPublicKey(opts.inboxAddress, "inbox")
      : null;

  const keys = [{ pubkey: feePayerPk, isSigner: true, isWritable: false }];
  if (inboxPk && !inboxPk.equals(feePayerPk)) {
    keys.push({ pubkey: inboxPk, isSigner: false, isWritable: false });
  }

  const tx = new Transaction({
    feePayer: feePayerPk,
    recentBlockhash: opts.recentBlockhash,
  });
  tx.add(
    new TransactionInstruction({
      programId: new PublicKey(SPL_MEMO_V2_PROGRAM_ID),
      keys,
      data: Buffer.from(utf8Encoder.encode(opts.memoText)),
    }),
  );

  validateForceIncludeTransaction(tx, {
    expectedFeePayer: opts.feePayer,
    expectedMemoText: opts.memoText,
    expectedInboxAddress: opts.inboxAddress,
  });
  return tx;
}

/**
 * L-7: Validates the prepared Force-Include response before displaying or signing:
 * - Pins `inboxAddress` to the canonical Comment Protocol Solana inbox.
 * - Enforces SPL Memo v2 size cap (`<= 566` UTF-8 bytes).
 * - Parses and validates the memo JSON envelope (`p`, `v`, `t`, `app`, `id`, optional `ar`).
 */
export function validatePreparedForceInclude(
  prep: ForceIncludePrepareResponse,
  record: Pick<WatchdogPostRecord, "id">,
): void {
  const inbox = typeof prep.inboxAddress === "string" ? prep.inboxAddress.trim() : "";
  if (inbox !== CANONICAL_FORCE_INCLUDE_INBOX) {
    throw new Error("Force-include inbox address does not match canonical protocol inbox");
  }
  const memoText = typeof prep.memoText === "string" ? prep.memoText : "";
  const byteLen = utf8Encoder.encode(memoText).length;
  if (byteLen === 0 || byteLen > MAX_SPL_MEMO_BYTES) {
    throw new Error(`Force-include memo payload must be 1..${MAX_SPL_MEMO_BYTES} UTF-8 bytes`);
  }
  let parsed: Record<string, unknown>;
  try {
    const raw = JSON.parse(memoText) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("not an object");
    }
    parsed = raw as Record<string, unknown>;
  } catch {
    throw new Error("Force-include memo payload is not valid JSON");
  }
  if (
    parsed.p !== "comment-protocol" ||
    parsed.v !== 1 ||
    parsed.t !== "fc" ||
    parsed.app !== TOPNEWS_APP_ID ||
    parsed.id !== record.id
  ) {
    throw new Error("Force-include memo payload does not match expected comment record");
  }
  if (parsed.ar !== undefined && parsed.ar !== null) {
    if (typeof parsed.ar !== "string" || !isValidArweaveTxId(parsed.ar)) {
      throw new Error("Force-include memo contains an invalid Arweave TX ID");
    }
  }
}

export function ingestVerifiedRecord(
  res: ForceIncludeIngestResponse,
  recordId: string,
): boolean {
  if (typeof res.commentId === "string" && res.commentId === recordId) return true;
  if (typeof res.id === "string" && res.id === recordId) return true;
  if (Array.isArray(res.commentIds) && res.commentIds.includes(recordId)) return true;
  if (Array.isArray(res.ingestedIds) && res.ingestedIds.includes(recordId)) return true;
  if (Array.isArray(res.ingestedComments) && res.ingestedComments.includes(recordId)) return true;
  return false;
}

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
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [working, setWorking] = useState(false);
  const [prepared, setPrepared] = useState<ForceIncludePrepareResponse | null>(null);
  const [manualTxSig, setManualTxSig] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ingestedTxSig, setIngestedTxSig] = useState<string | null>(null);
  const [copiedMemo, setCopiedMemo] = useState(false);

  useEffect(() => {
    setPrepared(null);
    setManualTxSig("");
    setStatusMsg(null);
    setErrorMsg(null);
    setIngestedTxSig(null);
    setCopiedMemo(false);
  }, [pathPrefix, itemId]);

  useEffect(() => {
    let cancelled = false;
    void loadWatchdogPosts().then((posts) => {
      if (!cancelled) {
        setWatchdogPosts(posts);
        setNowMs(Date.now());
      }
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
        const legacyTarget = sdkItemThreadTargetUrl("https://toptop.network", pathPrefix, itemId);
        const legacyHash = await computeTargetHashAsync(legacyTarget.type, legacyTarget.id);
        hashes.push(legacyHash);
      }
      if (!cancelled) setTargetHashes(hashes);
    })();
    return () => {
      cancelled = true;
    };
  }, [pathPrefix, itemId]);

  const loadedIds = useMemo(() => collectCommentIds(loadedComments), [loadedComments]);

  const threadWatchdogPosts = useMemo(() => {
    if (targetHashes.length === 0 || watchdogPosts.length === 0) {
      return [];
    }
    const targetSet = new Set(targetHashes);
    return watchdogPosts.filter((rec) => targetSet.has(rec.targetHash));
  }, [targetHashes, watchdogPosts]);

  // Re-check automatically once any freshly posted comment exits the 10s grace window.
  useEffect(() => {
    if (!threadLoaded || !filterIsAll || threadWatchdogPosts.length === 0) return;
    let earliestExpiry: number | null = null;
    for (const rec of threadWatchdogPosts) {
      if (loadedIds.has(rec.id)) continue;
      const expiry = rec.postedAt + WATCHDOG_GRACE_MS;
      if (expiry > nowMs && (earliestExpiry === null || expiry < earliestExpiry)) {
        earliestExpiry = expiry;
      }
    }
    if (earliestExpiry === null) return;
    const delayMs = Math.max(50, earliestExpiry - Date.now() + 50);
    const timer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [threadLoaded, filterIsAll, threadWatchdogPosts, loadedIds, nowMs]);

  const missingPosts = useMemo(() => {
    if (!threadLoaded || !filterIsAll || threadWatchdogPosts.length === 0) {
      return [];
    }
    return detectMissingWatchdogPosts(threadWatchdogPosts, loadedIds, {
      gracePeriodMs: WATCHDOG_GRACE_MS,
      nowMs,
    });
  }, [threadLoaded, filterIsAll, threadWatchdogPosts, loadedIds, nowMs]);

  if (missingPosts.length === 0 && !ingestedTxSig) {
    return null;
  }

  const activeRecord = missingPosts[0] ?? null;
  const safeSolscanUrl = buildSafeSolscanTxUrl(ingestedTxSig);

  const handleCopyMemo = async (memoText: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(memoText);
        setCopiedMemo(true);
        window.setTimeout(() => setCopiedMemo(false), 1800);
      }
    } catch {
      /* ignore clipboard permission errors */
    }
  };

  const handleForceInclude = async (record: WatchdogPostRecord) => {
    if (working) return;
    setWorking(true);
    setErrorMsg(null);
    setStatusMsg("Preparing compact Solana SPL Memo v2 payload...");
    try {
      const privyWallet = selectConnectedSolanaFallbackWallet(wallets);
      const privySigner = solanaSignTransactionFromWallet(privyWallet);
      const injected = !privySigner ? getInjectedSolanaProvider() : null;

      let feePayer: string | null =
        privyWallet?.address || privyWallet?.walletAddress || null;
      if (!feePayer && injected) {
        setStatusMsg("Connect your Solana wallet to prepare 1-click broadcast...");
        feePayer = await connectInjectedSolanaProvider(injected.provider, false).catch(() => null);
      }

      // M-22: Verify the local Ed25519 signature of the watchdog comment before preparing or broadcasting.
      setStatusMsg("Verifying local Ed25519 comment signature...");
      const sigOk = await verifyCommentSignatureAsync(record.signedComment).catch(() => false);
      if (!sigOk) {
        throw new Error(
          "Local Ed25519 signature verification failed — refusing to force-include a tampered or malformed comment.",
        );
      }

      const prep = await prepareForceIncludeComment({
        comment: record.signedComment,
        feePayer,
      });
      validatePreparedForceInclude(prep, record);
      setPrepared(prep);

      // Attempt direct 1-click broadcast if we have a connected feePayer and Solana wallet signer.
      if (feePayer && (privySigner || injected)) {
        try {
          const token = authenticated ? await getAccessToken().catch(() => null) : null;
          // M-11: TopNews-API's default `/wallets/solana-rpc` proxy strictly requires Bearer auth
          // for `sendTransaction`. Never prompt the user to sign a transaction destined for
          // `connection.sendRawTransaction` when `token` is missing — only allow external wallet
          // `signAndSendTransaction` without a TopNews RPC token.
          const usingDefaultRpcProxy = !(
            import.meta.env.VITE_SOLANA_RPC_URL as string | undefined
          )?.trim();
          const canUseExternalSignAndSend = Boolean(
            !privySigner && injected?.provider?.signAndSendTransaction,
          );
          if (usingDefaultRpcProxy && !token && !canUseExternalSignAndSend) {
            throw new Error(
              authenticated
                ? "Session expired. Please sign in again before broadcasting via the Solana RPC proxy."
                : "Sign in to broadcast via the TopNews Solana RPC proxy, or use an external Solana wallet (Phantom/Solflare/Backpack) that supports direct broadcast.",
            );
          }

          const connection = new Connection(
            getSolanaRpcEndpoint(),
            getSolanaConnectionConfig(token),
          );

          let tx: Transaction;
          if (prep.unsignedTxBase64) {
            setStatusMsg("Validating Solana Memo transaction before signing...");
            tx = Transaction.from(base64ToBytes(prep.unsignedTxBase64));
            validateForceIncludeTransaction(tx, {
              expectedFeePayer: feePayer,
              expectedMemoText: prep.memoText,
              expectedInboxAddress: prep.inboxAddress,
            });
          } else {
            setStatusMsg("Building Solana Memo transaction locally...");
            const { blockhash } = await connection.getLatestBlockhash("confirmed");
            tx = buildClientForceIncludeTransaction({
              feePayer,
              memoText: prep.memoText,
              inboxAddress: prep.inboxAddress,
              recentBlockhash: blockhash,
            });
          }

          setStatusMsg("Sign the Solana Memo transaction in your wallet...");
          let txSig = "";
          if (privySigner) {
            const signedTx = await privySigner(tx);
            txSig = await connection.sendRawTransaction(signedTx.serialize(), {
              skipPreflight: false,
            });
          } else if (injected) {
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
            if (!isValidSolanaTxSig(txSig)) {
              throw new Error("Wallet returned an invalid Solana transaction signature");
            }
            setStatusMsg("Confirming Solana L1 transaction...");
            await confirmSolanaSignatureHttp(connection, txSig, "confirmed");
            setStatusMsg("Ingesting force-included comment from Solana L1...");
            const ingestRes = await ingestForceIncludeTx(txSig);
            if (ingestVerifiedRecord(ingestRes, record.id)) {
              const remaining = await removeWatchdogPost(record.id);
              setWatchdogPosts(remaining);
              setPrepared(null);
              setManualTxSig("");
              setIngestedTxSig(txSig);
              setStatusMsg(null);
              onIngested();
              return;
            }
            setWatchdogPosts(await loadWatchdogPosts());
            setManualTxSig(txSig);
            setIngestedTxSig(null);
            setStatusMsg(
              "Solana TX confirmed, but the indexer has not confirmed this comment ID yet. Keeping your local backup — paste the TX signature below to retry ingestion.",
            );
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
    if (!isValidSolanaTxSig(sig)) {
      setErrorMsg("Please enter a valid Solana transaction signature.");
      setStatusMsg(null);
      return;
    }
    setWorking(true);
    setErrorMsg(null);
    setStatusMsg("Verifying Solana L1 transaction and ingesting...");
    try {
      const ingestRes = await ingestForceIncludeTx(sig);
      if (activeRecord && ingestVerifiedRecord(ingestRes, activeRecord.id)) {
        const remaining = await removeWatchdogPost(activeRecord.id);
        setWatchdogPosts(remaining);
        setPrepared(null);
        setManualTxSig("");
        setIngestedTxSig(sig);
        setStatusMsg(null);
        onIngested();
        return;
      }
      setWatchdogPosts(await loadWatchdogPosts());
      setIngestedTxSig(null);
      setStatusMsg(
        "Solana TX confirmed, but the indexer has not confirmed this comment ID yet. Keeping your local backup — paste the TX signature below to retry ingestion.",
      );
      onIngested();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to ingest force-include TX.");
      setStatusMsg(null);
    } finally {
      setWorking(false);
    }
  };

  const handleDismissActive = () => {
    if (working || !activeRecord) return;
    setPrepared(null);
    setManualTxSig("");
    setStatusMsg(null);
    setErrorMsg(null);
    setCopiedMemo(false);
    void removeWatchdogPost(activeRecord.id).then(setWatchdogPosts);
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
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexWrap: "wrap",
            marginBottom: activeRecord ? "6px" : 0,
            paddingBottom: activeRecord ? "6px" : 0,
            borderBottom: activeRecord ? "1px solid #f5d08a" : "none",
          }}
        >
          <span style={{ color: "#15803d", fontWeight: 600 }}>
            ✓ Force-included on Solana L1
          </span>
          {safeSolscanUrl ? (
            <a
              href={safeSolscanUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#053eff", textDecoration: "underline" }}
            >
              View TX on Solscan ↗
            </a>
          ) : null}
          <button
            type="button"
            disabled={working}
            onClick={() => setIngestedTxSig(null)}
            style={{
              background: "none",
              border: "none",
              color: "#828282",
              fontSize: "10px",
              cursor: working ? "not-allowed" : "pointer",
              padding: 0,
            }}
          >
            dismiss
          </button>
        </div>
      ) : null}
      {activeRecord ? (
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
              disabled={working}
              onClick={handleDismissActive}
              style={{
                background: "none",
                border: "none",
                color: "#828282",
                fontSize: "10px",
                cursor: working ? "not-allowed" : "pointer",
                opacity: working ? 0.5 : 1,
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
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                <div style={{ fontSize: "10px", color: "#555" }}>
                  SPL Memo v2 ({prepared.memoBytes}B / 566B max) · Inbox:{" "}
                  <code>{prepared.inboxAddress}</code>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyMemo(prepared.memoText)}
                  style={{
                    fontSize: "10px",
                    padding: "1px 6px",
                    backgroundColor: "#ffffff",
                    border: "1px solid #d1d5db",
                    borderRadius: "3px",
                    color: "#374151",
                    cursor: "pointer",
                  }}
                >
                  {copiedMemo ? "Copied ✓" : "Copy memo"}
                </button>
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
