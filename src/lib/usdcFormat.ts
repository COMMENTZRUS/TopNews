/** Format micro-USDC (6 decimals) as `$1,234.56` (or `-$1,234.56`), preserving sub-cent precision when `< $0.01`. */
export function fmtMicroUsdc(microStr: string | bigint): string {
  try {
    const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
    const neg = raw < 0n;
    const abs = neg ? -raw : raw;
    const whole = abs / 1_000_000n;
    const frac = abs % 1_000_000n;
    const cents = frac / 10_000n;
    const sign = neg ? "-" : "";
    if (whole === 0n && cents === 0n && frac > 0n) {
      return `${sign}$0.${frac.toString().padStart(6, "0").replace(/0+$/, "")}`;
    }
    return `${sign}$${whole.toLocaleString("en-US")}.${cents.toString().padStart(2, "0")}`;
  } catch {
    return "$0.00";
  }
}

/** Format micro-USDC with up to 4 fractional digits (at least 2) for payout history rows. */
export function fmtUsdc(microStr: string | bigint): string {
  try {
    const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
    const neg = raw < 0n;
    const abs = neg ? -raw : raw;
    const whole = abs / 1_000_000n;
    const frac = abs % 1_000_000n;
    const four = (frac / 100n).toString().padStart(4, "0").replace(/0+$/, "");
    const dec = four.length < 2 ? four.padEnd(2, "0") : four;
    return `${neg ? "-" : ""}$${whole.toLocaleString("en-US")}.${dec}`;
  } catch {
    return "$0.00";
  }
}

/** Format a numeric USDC amount as `$12.34` or `-$12.34`. */
export function formatUsdc(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  const rounded = Math.round(num * 100) / 100;
  if (Object.is(rounded, -0) || rounded === 0) return "$0.00";
  const neg = rounded < 0;
  return `${neg ? "-" : ""}$${Math.abs(rounded).toFixed(2)}`;
}

/**
 * Format a withdrawable numeric USDC balance truncated (floored toward zero) to cents
 * so displayed balances never round up past withdrawal validation or `Max` bounds.
 */
export function formatUsdcTruncated(val: number): string {
  const num = Number.isFinite(val) ? val : 0;
  const neg = num < 0;
  const cents = Math.floor(Math.abs(num) * 100 + 1e-9);
  if (cents === 0) return "$0.00";
  const whole = Math.floor(cents / 100);
  const rem = cents % 100;
  return `${neg ? "-" : ""}$${whole.toLocaleString("en-US")}.${String(rem).padStart(2, "0")}`;
}

/**
 * Format exact non-negative micro-USDC for numeric input fields (e.g. L1 `Max` button),
 * preserving full 6-decimal precision while trimming unnecessary trailing zeros beyond cents.
 */
export function formatMicroUsdcForInput(microStr: string | bigint): string {
  try {
    const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
    if (raw <= 0n) return "0.00";
    const whole = raw / 1_000_000n;
    const frac = (raw % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
    const dec = frac.length < 2 ? frac.padEnd(2, "0") : frac;
    return `${whole.toString()}.${dec}`;
  } catch {
    return "0.00";
  }
}

/** Minimal menu-bar format with cents: e.g. "15,000.00", "965.33", or "0.00". */
export function fmtMinimalPoolAmount(microStr: string | bigint): string {
  try {
    const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
    const neg = raw < 0n;
    const abs = neg ? -raw : raw;
    const whole = abs / 1_000_000n;
    const cents = (abs % 1_000_000n) / 10_000n;
    return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}.${cents.toString().padStart(2, "0")}`;
  } catch {
    return "0.00";
  }
}

/** Parse a user-entered dollar string into micro-USDC (`>= $0.01`, i.e. `>= 10_000n`), or `null`. */
export function parseUsdcMicro(input: string): bigint | null {
  const clean = input.trim().replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  try {
    const v = BigInt(whole) * 1_000_000n + BigInt(frac.padEnd(6, "0"));
    return v >= 10_000n ? v : null;
  } catch {
    return null;
  }
}

/** Truncate a wallet address or tx hash for compact display. */
export function shortAddress(address: string, head = 6, tail = 4): string {
  const minLen = head + tail + 2;
  if (!address || address.length <= minLen) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}
