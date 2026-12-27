import { describe, expect, it } from "vitest";
import {
  fmtMicroUsdc,
  fmtMinimalPoolAmount,
  fmtUsdc,
  formatMicroUsdcForInput,
  formatUsdc,
  formatUsdcTruncated,
} from "./usdcFormat";

describe("usdcFormat (L-7 negative sign placement, truncation & micro-USDC Max input)", () => {
  it("formats negative amounts with leading minus sign before $", () => {
    expect(formatUsdc(-10)).toBe("-$10.00");
    expect(formatUsdc(-0.01)).toBe("-$0.01");
    expect(formatUsdc(-0.001)).toBe("$0.00");
    expect(formatUsdc(0)).toBe("$0.00");
    expect(formatUsdc(12.345)).toBe("$12.35");

    expect(fmtMicroUsdc(-1_500_000n)).toBe("-$1.50");
    expect(fmtMicroUsdc("-10000000")).toBe("-$10.00");
    expect(fmtMicroUsdc(-500n)).toBe("-$0.0005");
    expect(fmtMicroUsdc(500n)).toBe("$0.0005");

    expect(fmtUsdc(-1_255_000n)).toBe("-$1.255");
    expect(fmtUsdc(-1_500_000n)).toBe("-$1.50");

    expect(fmtMinimalPoolAmount(-1_500_000n)).toBe("-1.50");
  });

  it("truncates withdrawable display balances toward zero without rounding up past thresholds", () => {
    expect(formatUsdcTruncated(0.999999)).toBe("$0.99");
    expect(formatUsdcTruncated(4.996)).toBe("$4.99");
    expect(formatUsdcTruncated(1.15)).toBe("$1.15");
    expect(formatUsdcTruncated(0.009)).toBe("$0.00");
    expect(formatUsdcTruncated(-10.999)).toBe("-$10.99");
  });

  it("formats L1 Max input directly from exact micro-USDC", () => {
    expect(formatMicroUsdcForInput("1234567")).toBe("1.234567");
    expect(formatMicroUsdcForInput("1500000")).toBe("1.50");
    expect(formatMicroUsdcForInput("10000000")).toBe("10.00");
    expect(formatMicroUsdcForInput("999999")).toBe("0.999999");
    expect(formatMicroUsdcForInput("0")).toBe("0.00");
    expect(formatMicroUsdcForInput("-500")).toBe("0.00");
  });
});
