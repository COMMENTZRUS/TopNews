import { Keypair } from "@solana/web3.js";
import { createKeyPairFromBytes, getBase58Decoder, signBytes } from "@solana/kit";
import { getCommentProtocolApiBase, PROTOCOL_NAME } from "./constants";
import { generateNonce } from "./canonical-comment";

const STORAGE_KEY = "tn_cp_web_delegated_session_v1";
const VOTE_SCHEMA = "vote.v1" as const;
const VOTE_SIGNATURE_DOMAIN = "COMMENT_PROTOCOL_VOTE_V1";

export type WebDelegatedSession = {
  ownerId: string;
  sessionToken: string;
  expiresAt: string;
  pubkey: string;
  secretKeyBase64: string;
};

export type SignedVoteV1 = {
  protocol: typeof PROTOCOL_NAME;
  schema: typeof VOTE_SCHEMA;
  voter: string;
  comment_id: string;
  comment_cid_hash: string;
  value: 1 | -1 | 0;
  created_at: string;
  nonce: string;
  client: string;
  signature: string;
};

let inFlightMint: { ownerId: string; promise: Promise<WebDelegatedSession | null> } | null = null;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function loadCachedSession(expectedOwnerId: string): WebDelegatedSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WebDelegatedSession>;
    if (
      typeof parsed.ownerId !== "string" ||
      parsed.ownerId !== expectedOwnerId ||
      typeof parsed.sessionToken !== "string" ||
      typeof parsed.pubkey !== "string" ||
      typeof parsed.secretKeyBase64 !== "string" ||
      typeof parsed.expiresAt !== "string"
    ) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (Date.parse(parsed.expiresAt) <= Date.now() + 60_000) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed as WebDelegatedSession;
  } catch {
    return null;
  }
}

export function clearWebDelegatedSession(): void {
  inFlightMint = null;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Generates an ephemeral Ed25519 keypair once per browser session (bound to `ownerId`)
 * and registers it with the authenticated Privy user via Comment Protocol's
 * `/api/v1/extension/session`, enabling 1-click Option 3 cryptographically signed votes
 * with zero wallet popups.
 */
export async function getOrCreateWebDelegatedSession(
  getAccessToken: () => Promise<string | null>,
  ownerId: string,
): Promise<WebDelegatedSession | null> {
  if (!ownerId) return null;
  const cached = loadCachedSession(ownerId);
  if (cached) return cached;

  if (inFlightMint && inFlightMint.ownerId === ownerId) {
    return inFlightMint.promise;
  }

  const promise = (async (): Promise<WebDelegatedSession | null> => {
    const privyToken = await getAccessToken().catch(() => null);
    if (!privyToken) return null;

    const kp = Keypair.generate();
    const pubkey = kp.publicKey.toBase58();
    const secretKeyBase64 = bytesToBase64(kp.secretKey);

    try {
      const baseUrl = getCommentProtocolApiBase().replace(/\/$/, "");
      const res = await fetch(`${baseUrl}/api/v1/extension/session`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${privyToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ extPubkey: pubkey }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        sessionToken?: string;
        expiresAt?: string;
      };
      if (!data.sessionToken || !data.expiresAt) return null;
      const session: WebDelegatedSession = {
        ownerId,
        sessionToken: data.sessionToken,
        expiresAt: data.expiresAt,
        pubkey,
        secretKeyBase64,
      };
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      } catch {
        /* ignore private mode quota */
      }
      return session;
    } catch {
      return null;
    } finally {
      if (inFlightMint?.ownerId === ownerId) {
        inFlightMint = null;
      }
    }
  })();

  inFlightMint = { ownerId, promise };
  return promise;
}

export async function signWebSessionMessage(
  session: WebDelegatedSession,
  message: string,
): Promise<string> {
  const secretKey = base64ToBytes(session.secretKeyBase64);
  const cryptoKeyPair = await createKeyPairFromBytes(secretKey);
  const sigBytes = await signBytes(
    cryptoKeyPair.privateKey,
    new TextEncoder().encode(message),
  );
  return getBase58Decoder().decode(sigBytes);
}

export async function signWebVotePayload(input: {
  session: WebDelegatedSession;
  commentId: string;
  commentCidHash: string;
  value: 1 | -1 | 0;
  client?: string;
}): Promise<SignedVoteV1> {
  const created_at = new Date().toISOString();
  const nonce = generateNonce();
  const client = input.client ?? "topnews-web";

  const message = [
    VOTE_SIGNATURE_DOMAIN,
    VOTE_SCHEMA,
    input.session.pubkey,
    input.commentId,
    input.commentCidHash,
    String(input.value),
    created_at,
    nonce,
    client,
  ].join("\n");

  const signature = await signWebSessionMessage(input.session, message);

  return {
    protocol: PROTOCOL_NAME,
    schema: VOTE_SCHEMA,
    voter: input.session.pubkey,
    comment_id: input.commentId,
    comment_cid_hash: input.commentCidHash,
    value: input.value,
    created_at,
    nonce,
    client,
    signature,
  };
}
