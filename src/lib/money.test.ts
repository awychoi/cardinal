import { describe, expect, it } from "vitest";
import { parseCurrencyAmount } from "./money";

describe("parseCurrencyAmount", () => {
  it.each([
    ["12.34", 1234],
    ["$1,234.56", 123456],
    [" (45.00) ", -4500],
    ["-0.01", -1],
    ["0.00", 0],
    ["1,000", 100000],
    ["1234.56", 123456],
    ["1.2300", 123],
    [".50", 50],
    ["1.", 100],
  ])("matches the backend parser for %j", (input, minor) => {
    expect(parseCurrencyAmount(input, "USD")).toEqual({ ok: true, minor });
  });

  it.each([
    "1,23.45",
    "1.2.3",
    "1e3",
    "12,34",
    "NaN",
    "inf",
    "",
    "   ",
    "$",
    "--1.00",
    "0x10",
    "1 2",
    "12.3.4",
    "abc",
    "12.34.56",
    "1,2,3",
  ])("rejects malformed input %j like the backend", (input) => {
    const parsed = parseCurrencyAmount(input, "USD");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(["invalid", "empty"]).toContain(parsed.reason);
  });

  it("rejects excess precision and out-of-range values", () => {
    expect(parseCurrencyAmount("1.005", "USD")).toEqual({ ok: false, reason: "precision" });
    expect(parseCurrencyAmount("2.675", "USD")).toEqual({ ok: false, reason: "precision" });
    expect(parseCurrencyAmount("10000000000000000.00", "USD")).toEqual({
      ok: false,
      reason: "range",
    });
    expect(parseCurrencyAmount("-9999999999999999999", "USD")).toEqual({
      ok: false,
      reason: "range",
    });
    expect(parseCurrencyAmount("10000000000000.01", "USD")).toEqual({
      ok: false,
      reason: "range",
    });
  });

  it("uses the currency exponent", () => {
    expect(parseCurrencyAmount("¥1,234", "JPY")).toEqual({ ok: true, minor: 1234 });
    expect(parseCurrencyAmount("1.5", "JPY")).toEqual({ ok: false, reason: "precision" });
    expect(parseCurrencyAmount("1.234", "BHD")).toEqual({ ok: true, minor: 1234 });
    expect(parseCurrencyAmount("1.00", "XYZ")).toEqual({
      ok: false,
      reason: "unsupported_currency",
    });
  });
});
