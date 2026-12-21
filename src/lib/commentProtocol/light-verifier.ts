import nacl from "tweetnacl";
import {
  CONTENT_ADDRESSED_COMMENT_ID_RE,
  CUSTOM_INDEXER_STORAGE_KEY,
  loadCustomIndexerOrigin,
  saveCustomIndexerOrigin,
  SIGNATURE_DOMAIN,
  type CanonicalCommentV1,
  type LegacyComment,
  type LocalVerificationResult,
} from "./constants";

export { CUSTOM_INDEXER_STORAGE_KEY, loadCustomIndexerOrigin, saveCustomIndexerOrigin };
export type { LocalVerificationResult };

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE58_MAP = new Map(
  Array.from(BASE58_ALPHABET).map((ch, idx) => [ch, idx]),
);
const HEX_32_RE = CONTENT_ADDRESSED_COMMENT_ID_RE;

export const WATCHDOG_POSTS_STORAGE_KEY = "cp_watchdog_posts_v1";
const MAX_WATCHDOG_ENTRIES = 30;
const WATCHDOG_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type VerifiableCommentInput = {
  id: string;
  body: string;
  authorWallet?: string;
  parentId?: string | null;
  targetHash?: string;
  signature?: string;
  nonce?: string;
  client?: string;
  signedCreatedAt?: string;
  createdAt?: string;
  merkleRoot?: string | null;
  leafHash?: string | null;
  leafIndex?: number | null;
  merkleProof?: string[] | null;
  arweaveTxId?: string | null;
  source?: string;
};

export type WatchdogPostRecord = {
  id: string;
  targetHash: string;
  pathPrefix: string;
  itemId: string;
  bodyPreview: string;
  postedAt: number;
  signedComment: CanonicalCommentV1;
};

export function decodeBase58(input: string): Uint8Array | null {
  if (!input || typeof input !== "string") return null;
  const bytes: number[] = [0];
  for (let i = 0; i < input.length; i++) {
    const val = BASE58_MAP.get(input[i]);
    if (val === undefined) return null;
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < input.length && input[i] === "1"; i++) {
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!HEX_32_RE.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const buf = new Uint8Array(data.byteLength);
  buf.set(data);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return new Uint8Array(digest);
}

async function sha256HexUtf8(text: string): Promise<string> {
  const bytes = await sha256Bytes(new TextEncoder().encode(text));
  return bytesToHex(bytes);
}

/**
 * Verifies an RFC-6962 Merkle inclusion proof locally in the browser using WebCrypto SHA-256.
 */
export async function verifyMerkleProofLocally(
  leafHex: string,
  leafIndex: number,
  proof: string[],
  rootHex: string,
): Promise<boolean> {
  if (
    !HEX_32_RE.test(leafHex) ||
    !HEX_32_RE.test(rootHex) ||
    !Number.isInteger(leafIndex) ||
    leafIndex < 0
  ) {
    return false;
  }
  let computed = hexToBytes(leafHex);
  if (!computed) return false;
  let idx = leafIndex;
  for (const sibHex of proof) {
    const sibling = hexToBytes(sibHex);
    if (!sibling) return false;
    const combined = new Uint8Array(1 + 32 + 32);
    combined[0] = 0x01; // RFC-6962 internal node prefix
    if (idx % 2 === 0) {
      combined.set(computed, 1);
      combined.set(sibling, 33);
    } else {
      combined.set(sibling, 1);
      combined.set(computed, 33);
    }
    computed = await sha256Bytes(combined);
    idx = Math.floor(idx / 2);
  }
  if (idx !== 0) return false;
  return bytesToHex(computed) === rootHex;
}

/**
 * Cryptographically verifies a Comment Protocol comment locally in the browser:
 * 1. Reconstructs the Protocol v1 signing message and checks the Ed25519 signature via tweetnacl.
 * 2. When anchored with Merkle proof metadata, verifies the RFC-6962 inclusion proof via WebCrypto.
 * 3. Flags content-addressed `commentId` status (`sha256(canonicalJson)`).
 */
export async function verifyCommentLocally(
  node: VerifiableCommentInput,
): Promise<LocalVerificationResult> {
  const contentAddressed = HEX_32_RE.test(node.id);
  const hasSigFields = Boolean(
    node.signature &&
      node.authorWallet &&
      node.targetHash &&
      node.nonce &&
      node.client &&
      (node.signedCreatedAt || node.createdAt),
  );

  let sigValid: boolean | null = null;
  if (hasSigFields && typeof crypto !== "undefined" && crypto.subtle) {
    try {
      const pubBytes = decodeBase58(node.authorWallet!);
      const sigBytes = decodeBase58(node.signature!);
      if (!pubBytes || pubBytes.length !== 32 || !sigBytes || sigBytes.length !== 64) {
        sigValid = false;
      } else {
        const bodyHash = await sha256HexUtf8(node.body);
        const candidates = Array.from(
          new Set(
            [node.signedCreatedAt, node.createdAt].filter(
              (v): v is string => typeof v === "string" && v.length > 0,
            ),
          ),
        );
        sigValid = false;
        for (const ts of candidates) {
          const msg = [
            SIGNATURE_DOMAIN,
            "comment.v1",
            node.authorWallet!,
            node.targetHash!,
            node.parentId ?? "",
            bodyHash,
            ts,
            node.nonce!,
            node.client!,
          ].join("\n");
          const msgBytes = new TextEncoder().encode(msg);
          if (nacl.sign.detached.verify(msgBytes, sigBytes, pubBytes)) {
            sigValid = true;
            break;
          }
        }
      }
    } catch {
      sigValid = false;
    }
  }

  let merkleValid: boolean | null = null;
  if (
    typeof crypto !== "undefined" &&
    crypto.subtle &&
    node.merkleRoot &&
    node.leafHash &&
    typeof node.leafIndex === "number" &&
    Array.isArray(node.merkleProof)
  ) {
    merkleValid = await verifyMerkleProofLocally(
      node.leafHash,
      node.leafIndex,
      node.merkleProof,
      node.merkleRoot,
    );
  }

  if (sigValid === false || merkleValid === false) {
    const reasons = [
      sigValid === false ? "Ed25519 signature invalid" : null,
      merkleValid === false ? "Merkle proof invalid" : null,
    ].filter(Boolean);
    return {
      status: "tampered",
      sigValid,
      merkleValid,
      contentAddressed,
      summary: `Local verification failed: ${reasons.join(" · ")}`,
    };
  }

  if (sigValid === true) {
    const parts = [
      "Ed25519 signature verified in browser",
      merkleValid === true ? "RFC-6962 Merkle proof verified" : null,
      contentAddressed ? "Content-addressed ID" : null,
      node.arweaveTxId ? "Permanent Arweave DA" : null,
      node.source === "solana_force_include" ? "L1 Force-Included" : null,
    ].filter(Boolean);
    return {
      status: "verified",
      sigValid,
      merkleValid,
      contentAddressed,
      summary: parts.join(" · "),
    };
  }

  return {
    status: "legacy",
    sigValid: null,
    merkleValid,
    contentAddressed,
    summary: "Legacy indexer record (missing signature fields for local Ed25519 check)",
  };
}

/**
 * Recursively runs `verifyCommentLocally` on a tree of fetched protocol comments
 * (skipping legacy Postgres comments where `isLegacy === true`).
 */
export async function verifyLegacyCommentTreeLocally(
  nodes: LegacyComment[],
): Promise<LegacyComment[]> {
  return Promise.all(
    nodes.map(async (c) => {
      const nextReplies = Array.isArray(c.replyNodes)
        ? await verifyLegacyCommentTreeLocally(c.replyNodes)
        : c.replyNodes;
      if (c.isLegacy) {
        return nextReplies ? { ...c, replyNodes: nextReplies } : c;
      }
      const localVerification = await verifyCommentLocally({
        id: c._id,
        body: c.comment,
        authorWallet: c.authorWallet,
        parentId: c.parentId ?? null,
        targetHash: c.targetHash,
        signature: c.signature,
        nonce: c.nonce,
        client: c.client,
        signedCreatedAt: c.signedCreatedAt,
        createdAt: c.createdAt,
        merkleRoot: c.merkleRoot,
        leafHash: c.leafHash ?? c.cidHash,
        leafIndex: c.leafIndex,
        merkleProof: c.merkleProof,
        arweaveTxId: c.arweaveTxId,
        source: c.source,
      });
      return {
        ...c,
        localVerification,
        ...(nextReplies ? { replyNodes: nextReplies } : {}),
      };
    }),
  );
}

export function loadWatchdogPosts(): WatchdogPostRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(WATCHDOG_POSTS_STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const cutoff = Date.now() - WATCHDOG_TTL_MS;
    return (list as WatchdogPostRecord[]).filter(
      (r) =>
        r &&
        typeof r.id === "string" &&
        typeof r.targetHash === "string" &&
        typeof r.postedAt === "number" &&
        r.postedAt >= cutoff &&
        Boolean(r.signedComment?.signature),
    );
  } catch {
    return [];
  }
}

export function recordWatchdogPost(record: WatchdogPostRecord): void {
  if (typeof window === "undefined") return;
  try {
    const prev = loadWatchdogPosts();
    const deduped = [record, ...prev.filter((p) => p.id !== record.id)].slice(
      0,
      MAX_WATCHDOG_ENTRIES,
    );
    window.localStorage.setItem(WATCHDOG_POSTS_STORAGE_KEY, JSON.stringify(deduped));
  } catch {
    /* ignore storage quota issues */
  }
}

export function removeWatchdogPost(commentId: string): void {
  if (typeof window === "undefined" || !commentId) return;
  try {
    const prev = loadWatchdogPosts();
    const filtered = prev.filter((p) => p.id !== commentId);
    window.localStorage.setItem(WATCHDOG_POSTS_STORAGE_KEY, JSON.stringify(filtered));
  } catch {
    /* ignore storage quota issues */
  }
}
