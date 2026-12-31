import { useCallback, useRef, useState } from "react";
import {
  usePrivy,
  useSignMessage,
  useViewerSession,
  useWallets,
  type WalletLike,
} from "../assets/providers/authBridge";
import {
  isPrivateHeadlineBoard,
  postItemComment,
  type LegacyComment,
} from "../lib/commentProtocol/adapter";
import { solanaSignTransactionFromWallet } from "../lib/commentProtocol/wallet";
import {
  getLinkedWalletAddressesForChain,
  isWalletAddressLinkedForChain,
  selectSolanaWallet,
} from "../lib/usdcTransfers";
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
 * prefers a live connected `solanaWallets` entry (`signerSource === "live"`, e.g. embedded
 * or actively connected linked external wallet), strictly excluding unlinked browser extensions
 * (H-10), and returns `null` rather than falling back to a disconnected external wallet
 * synthesized from `user.linkedAccounts` (`signerSource === "linked"`).
 */
export function selectConnectedSolanaFallbackWallet(
  wallets: WalletLike[],
  allowedAddresses?: readonly string[],
): WalletLike | null {
  const solWallets = getSolanaWallets(wallets).filter((w) => {
    if (w.isEmbedded) return true;
    const addr = (w.address || w.walletAddress || "").trim();
    if (allowedAddresses !== undefined) {
      return isWalletAddressLinkedForChain("solana", addr, allowedAddresses);
    }
    return w.isLinkedAccount !== false;
  });
  if (solWallets.length === 0) return null;
  const connectedEmbedded = solWallets.find(
    (w) => w.isEmbedded && w.signerSource === "live",
  );
  // In privyMount, live `solanaWallets` entries are pushed before `linkedAccounts` entries.
  // Require `signerSource === "live"` so disconnected linked wallets with wrapper signers aren't preferred.
  const firstLiveExternal = solWallets.find(
    (w) => !w.isEmbedded && w.signerSource === "live",
  );
  if (firstLiveExternal) {
    return firstLiveExternal;
  }
  return connectedEmbedded ?? null;
}

/**
 * Shared submit hook for Comment Protocol comments & replies (and private `a-rich-mans-news`
 * comments/replies routed exclusively to `TopNews-API`).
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

        const ownerId = user?.id ?? null;

        // H-V3-1: Private `a-rich-mans-news` board posts strictly via TopNews-API with Bearer auth
        // (zero Solana wallet requirement, zero wallet signing, zero Comment Protocol calls).
        if (isPrivateHeadlineBoard(null, input.pathPrefix)) {
          const token = await getAccessToken();
          return await postItemComment({
            body: trimmed,
            pathPrefix: input.pathPrefix,
            itemId: input.itemId,
            parentId: input.parentId ?? null,
            parentAuthor: input.parentAuthor ?? null,
            parentAuthorWallet: input.parentAuthorWallet ?? null,
            authorLabel: username,
            accessToken: token,
            ownerId,
            getAccessToken,
          });
        }

        // H-10: Restrict Solana wallet selection strictly to linked/embedded accounts so
        // auto-connected unlinked browser extensions never hijack `ownerWallet` or signing fallback.
        const linkedSolAddrs = getLinkedWalletAddressesForChain(user, wallets, "solana");
        const authorizedSolWallets = wallets.filter((w) => {
          const addr = (w.address || w.walletAddress || "").trim();
          if (!addr || detectWalletChain(addr, w.chainType) !== "solana") return false;
          return (
            Boolean(w.isEmbedded) ||
            isWalletAddressLinkedForChain("solana", addr, linkedSolAddrs)
          );
        });
        const primarySolanaWallet =
          linkedSolAddrs.length > 0
            ? selectSolanaWallet(authorizedSolWallets, linkedSolAddrs)
            : null;
        const fallbackSolanaWallet = selectConnectedSolanaFallbackWallet(
          authorizedSolWallets,
          linkedSolAddrs,
        );

        // L-V3-8: Keep `primarySolanaWallet` solely for `ownerWallet` metadata; pass ONLY a live
        // connected wallet as the direct-signing fallback address so `adapter.ts` invokes `ensureWallet()`.
        const ownerWalletAddress =
          primarySolanaWallet?.address ||
          primarySolanaWallet?.walletAddress ||
          null;

        const existingFallbackWalletAddress =
          fallbackSolanaWallet?.address ||
          fallbackSolanaWallet?.walletAddress ||
          null;

        const walletAddress =
          existingFallbackWalletAddress || (!ownerId ? await ensureSolanaWallet() : null);

        if (!ownerId && !walletAddress) {
          setPostError(
            input.missingWalletMessage ?? "Connect a Solana wallet to post comments.",
          );
          return null;
        }

        const connectedEmbeddedWallet = getSolanaWallets(wallets).find(
          (w) => w.isEmbedded && w.signerSource === "live",
        );
        const connectedEmbeddedAddress =
          connectedEmbeddedWallet?.address || connectedEmbeddedWallet?.walletAddress || null;

        const token = await getAccessToken();
        const created = await postItemComment({
          body: trimmed,
          pathPrefix: input.pathPrefix,
          itemId: input.itemId,
          parentId: input.parentId ?? null,
          parentAuthor: input.parentAuthor ?? null,
          parentAuthorWallet: input.parentAuthorWallet ?? null,
          walletAddress,
          ownerWallet: ownerWalletAddress,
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
          signTransaction: solanaSignTransactionFromWallet(fallbackSolanaWallet),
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
      user,
      wallets,
    ],
  );

  return { posting, postError, setPostError, submitComment };
}
