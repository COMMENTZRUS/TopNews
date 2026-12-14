/** Format micro-USDC (6 decimals) as `$1,234.56`, preserving sub-cent precision when `< $0.01`. */
export function fmtMicroUsdc(microStr: string | bigint): string {
  try {
    const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
    const whole = raw / 1_000_000n;
    const frac = raw % 1_000_000n;
    const cents = frac / 10_000n;
    if (whole === 0n && cents === 0n && frac > 0n) {
      return `$0.${frac.toString().padStart(6, "0").replace(/0+$/, "")}`;
    }
    return `$${whole.toLocaleString("en-US")}.${cents.toString().padStart(2, "0")}`;
  } catch {
    return "$0.00";
  }
}

/** Format micro-USDC with up to 4 fractional digits (at least 2) for payout history rows. */
export function fmtUsdc(microStr: string | bigint): string {
  try {
    const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
    const whole = raw / 1_000_000n;
    const frac = raw % 1_000_000n;
    const four = (frac / 100n).toString().padStart(4, "0").replace(/0+$/, "");
    const dec = four.length < 2 ? four.padEnd(2, "0") : four;
    return `$${whole.toLocaleString("en-US")}.${dec}`;
  } catch {
    return "$0.00";
  }
}

/** Format a numeric USDC amount as `$12.34`. */
export function formatUsdc(val: number): string {
  return `$${(Number.isFinite(val) ? val : 0).toFixed(2)}`;
}

/** Minimal menu-bar format with cents: e.g. "15,000.00", "965.33", or "0.00". */
export function fmtMinimalPoolAmount(microStr: string | bigint): string {
  try {
    const raw = typeof microStr === "bigint" ? microStr : BigInt(microStr || "0");
    const whole = raw / 1_000_000n;
    const cents = (raw % 1_000_000n) / 10_000n;
    return `${whole.toLocaleString("en-US")}.${cents.toString().padStart(2, "0")}`;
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
