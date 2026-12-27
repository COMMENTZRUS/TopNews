import { useCallback, useRef, useState } from "react";
import {
  usePrivy,
  useSignMessage,
  useViewerSession,
  useWallets,
  type WalletLike,
} from "../assets/providers/authBridge";
import { postItemComment, type LegacyComment } from "../lib/commentProtocol/adapter";
import { solanaSignTransactionFromWallet } from "../lib/commentProtocol/wallet";
import { selectSolanaWallet } from "../lib/usdcTransfers";
import { detectWalletChain } from "../lib/walletNormalize";

export interface SubmitProtocolCommentInput {
  body: string;
  pathPrefix: string;
  itemId: string;
  parentId?: string | null;
  parentAuthor?: string | null;
  parentAuthorWallet?: string | null;
  missingWalletMessage?: string;
}

function getSolanaWallets(wallets: WalletLike[]): WalletLike[] {
  return wallets.filter((w) => {
    const addr = (w.address || w.walletAddress || "").trim();
    return Boolean(addr) && detectWalletChain(addr, w.chainType) === "solana";
  });
}

/**
 * Selects the best Solana wallet for direct `signMessage` fallback:
 * prefers a live connected `solanaWallets` entry (`signerSource === "live"`, either external
 * or embedded) over a disconnected external wallet synthesized from `user.linkedAccounts`
 * (`signerSource === "linked"`).
 */
export function selectConnectedSolanaFallbackWallet(wallets: WalletLike[]): WalletLike | null {
  const solWallets = getSolanaWallets(wallets);
  if (solWallets.length === 0) return null;
  const connectedEmbedded = solWallets.find(
    (w) => w.isEmbedded && w.signerSource === "live",
  );
  // In privyMount, live `solanaWallets` entries are pushed before `linkedAccounts` entries.
  // If an external wallet appears first with `signerSource === "live"`, it came from live `solanaWallets`.
  const firstWallet = solWallets[0];
  if (firstWallet && !firstWallet.isEmbedded && firstWallet.signerSource === "live") {
    return firstWallet;
  }
  const liveExternal = solWallets.find((w) => !w.isEmbedded && w.signerSource === "live");
  return connectedEmbedded ?? liveExternal ?? selectSolanaWallet(wallets);
}

/**
 * Shared submit hook for Comment Protocol comments & replies.
 * Handles auth/readiness checks, strict Solana wallet selection (with lazy `ensureSolanaWallet`
 * fallback), synchronous in-flight posting lock, signing, and error state.
 */
export function useProtocolCommentSubmit() {
  const { ready, authenticated, user, login, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { signMessage } = useSignMessage();
  const { wallets, ensureSolanaWallet } = useWallets();

  const submittingRef = useRef(false);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  const submitComment = useCallback(
    async (input: SubmitProtocolCommentInput): Promise<LegacyComment | null> => {
      const trimmed = input.body.trim();
      // M2: Acquire synchronous ref lock before any await to prevent double-submits.
      if (submittingRef.current || !trimmed) return null;
      setPostError(null);

      if (!authenticated) {
        login();
        return null;
      }
      if (!ready) {
        setPostError("Connecting wallet, try again in a second...");
        return null;
      }

      submittingRef.current = true;
      setPosting(true);
      try {
        const username = await resolveUsername();
        if (!username) {
          login();
          return null;
        }

        const primarySolanaWallet = selectSolanaWallet(wallets);
        const fallbackSolanaWallet = selectConnectedSolanaFallbackWallet(wallets);
        const ownerId = user?.id ?? null;

        const existingWalletAddress =
          fallbackSolanaWallet?.address ||
          fallbackSolanaWallet?.walletAddress ||
          primarySolanaWallet?.address ||
          primarySolanaWallet?.walletAddress ||
          null;

        const walletAddress =
          existingWalletAddress || (!ownerId ? await ensureSolanaWallet() : null);

        if (!ownerId && !walletAddress) {
          setPostError(
            input.missingWalletMessage ?? "Connect a Solana wallet to post comments.",
          );
          return null;
        }

        const connectedEmbeddedAddress =
          getSolanaWallets(wallets).find(
            (w) => w.isEmbedded && w.signerSource === "live",
          )?.address ?? null;

        const token = await getAccessToken();
        const created = await postItemComment({
          body: trimmed,
          pathPrefix: input.pathPrefix,
          itemId: input.itemId,
          parentId: input.parentId ?? null,
          parentAuthor: input.parentAuthor ?? null,
          parentAuthorWallet: input.parentAuthorWallet ?? null,
          walletAddress,
          // H6: Lazily ensure an embedded Solana wallet inside the direct-signing fallback
          // path even when `ownerId` is truthy (e.g. email users if delegated session fails).
          ensureWallet: async () => {
            if (connectedEmbeddedAddress) return connectedEmbeddedAddress;
            const ensured = await ensureSolanaWallet();
            if (!ensured) {
              throw new Error(
                input.missingWalletMessage ?? "Connect a Solana wallet to post comments.",
              );
            }
            return ensured;
          },
          authorLabel: username,
          accessToken: token,
          ownerId,
          getAccessToken,
          signMessage: async (message, address) => {
            const { signature } = await signMessage(
              { message },
              { address, uiOptions: { showWalletUIs: false } },
            );
            return signature;
          },
          signTransaction: solanaSignTransactionFromWallet(
            fallbackSolanaWallet ?? primarySolanaWallet,
          ),
        });
        return created;
      } catch (err) {
        setPostError(err instanceof Error ? err.message : "Failed to post comment.");
        return null;
      } finally {
        submittingRef.current = false;
        setPosting(false);
      }
    },
    [
      authenticated,
      ensureSolanaWallet,
      getAccessToken,
      login,
      ready,
      resolveUsername,
      signMessage,
      user?.id,
      wallets,
    ],
  );

  return { posting, postError, setPostError, submitComment };
}
