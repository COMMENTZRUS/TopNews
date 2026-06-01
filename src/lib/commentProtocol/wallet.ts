import type { Transaction } from "@solana/web3.js";

export function solanaSignTransactionFromWallet(
  wallet: unknown,
): ((tx: Transaction) => Promise<Transaction>) | undefined {
  const w = wallet as WalletLike | null | undefined;
  if (!w?.signTransaction) return undefined;
  return (tx) => w.signTransaction!(tx);
}

type WalletLike = {
  signTransaction?: (tx: Transaction) => Promise<Transaction>;
};
