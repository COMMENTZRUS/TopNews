import { useCallback, useState } from "react";
import {
  usePrivy,
  useSignMessage,
  useViewerSession,
  useWallets,
} from "../assets/providers/authBridge";
import { postItemComment, type LegacyComment } from "../lib/commentProtocol/adapter";
import { solanaSignTransactionFromWallet } from "../lib/commentProtocol/wallet";
import { selectSolanaWallet } from "../lib/usdcTransfers";

export interface SubmitProtocolCommentInput {
  body: string;
  pathPrefix: string;
  itemId: string;
  parentId?: string | null;
  parentAuthor?: string | null;
  parentAuthorWallet?: string | null;
  missingWalletMessage?: string;
}

/**
 * Shared submit hook for Comment Protocol comments & replies.
 * Handles auth/readiness checks, strict Solana wallet selection (with `ensureSolanaWallet` fallback),
 * in-flight posting lock, signing, and error state.
 */
export function useProtocolCommentSubmit() {
  const { ready, authenticated, user, login, getAccessToken } = usePrivy();
  const { resolveUsername } = useViewerSession();
  const { signMessage } = useSignMessage();
  const { wallets, ensureSolanaWallet } = useWallets();

  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  const submitComment = useCallback(
    async (input: SubmitProtocolCommentInput): Promise<LegacyComment | null> => {
      const trimmed = input.body.trim();
      if (posting || !trimmed) return null;
      setPostError(null);

      if (!authenticated) {
        login();
        return null;
      }
      if (!ready) {
        setPostError("Connecting wallet, try again in a second...");
        return null;
      }
      const username = await resolveUsername();
      if (!username) {
        login();
        return null;
      }

      const solanaWallet = selectSolanaWallet(wallets);
      const ownerId = user?.id ?? null;
      const existingWalletAddress =
        solanaWallet?.address || solanaWallet?.walletAddress || null;
      const walletAddress =
        existingWalletAddress || (!ownerId ? await ensureSolanaWallet() : null);
      if (!ownerId && !walletAddress) {
        setPostError(
          input.missingWalletMessage ?? "Connect a Solana wallet to post comments.",
        );
        return null;
      }

      setPosting(true);
      try {
        const token = await getAccessToken();
        const created = await postItemComment({
          body: trimmed,
          pathPrefix: input.pathPrefix,
          itemId: input.itemId,
          parentId: input.parentId ?? null,
          parentAuthor: input.parentAuthor ?? null,
          parentAuthorWallet: input.parentAuthorWallet ?? null,
          walletAddress,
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
          signTransaction: solanaSignTransactionFromWallet(solanaWallet),
        });
        return created;
      } catch (err) {
        setPostError(err instanceof Error ? err.message : "Failed to post comment.");
        return null;
      } finally {
        setPosting(false);
      }
    },
    [
      authenticated,
      ensureSolanaWallet,
      getAccessToken,
      login,
      posting,
      ready,
      resolveUsername,
      signMessage,
      user?.id,
      wallets,
    ],
  );

  return { posting, postError, setPostError, submitComment };
}
