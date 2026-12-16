/**
 * Money input parsing for the renderer. The rules mirror the Rust
 * `parse_amount_to_minor` boundary parser so the form rejects bad input before
 * the backend does, without ever becoming the authority on stored values.
 */

export const MONEY_MINOR_LIMIT = 1_000_000_000_000;

/** Currencies the ledger can hold. The backend validates the same set. */
export const SUPPORTED_CURRENCIES: ReadonlyArray<{ code: string; label: string }> = [
  { code: "USD", label: "US dollar" },
  { code: "EUR", label: "Euro" },
  { code: "GBP", label: "British pound" },
  { code: "CAD", label: "Canadian dollar" },
  { code: "AUD", label: "Australian dollar" },
  { code: "NZD", label: "New Zealand dollar" },
  { code: "CHF", label: "Swiss franc" },
  { code: "JPY", label: "Japanese yen" },
  { code: "KRW", label: "South Korean won" },
  { code: "BHD", label: "Bahraini dinar" },
  { code: "KWD", label: "Kuwaiti dinar" },
  { code: "OMR", label: "Omani rial" },
];

export type MoneyParseFailure =
  | "empty"
  | "invalid"
  | "precision"
  | "range"
  | "unsupported_currency";

export type MoneyParseResult =
  | { ok: true; minor: number }
  | { ok: false; reason: MoneyParseFailure };

/** Currency exponent (digits after the decimal separator), as the backend defines it. */
export function currencyExponent(currency: string): number | null {
  switch (currency) {
    case "USD":
    case "EUR":
    case "GBP":
    case "CAD":
    case "AUD":
    case "NZD":
    case "CHF":
      return 2;
    case "JPY":
    case "KRW":
      return 0;
    case "BHD":
    case "KWD":
    case "OMR":
      return 3;
    default:
      return null;
  }
}

const CURRENCY_SYMBOLS = ["$", "€", "£", "¥"];

/**
 * Parse a formatted decimal amount into integer minor units. Accepts optional
 * leading currency symbol, validated thousands grouping, a single decimal
 * point, parentheses or a leading sign for negatives. Rejects exponents,
 * ambiguous grouping, excess precision (except extra trailing zeros), controls,
 * and values outside the backend's ±1e12 minor-unit range.
 */
export function parseCurrencyAmount(input: string, currency: string): MoneyParseResult {
  const exponent = currencyExponent(currency);
  if (exponent === null) return { ok: false, reason: "unsupported_currency" };

  const trimmed = input.trim();
  if (trimmed === "") return { ok: false, reason: "empty" };
  if (/\p{Cc}/u.test(trimmed)) return { ok: false, reason: "invalid" };

  let text = trimmed;
  let negative = false;
  if (text.startsWith("(")) {
    if (!text.endsWith(")")) return { ok: false, reason: "invalid" };
    negative = true;
    text = text.slice(1, -1).trim();
  }
  for (const symbol of CURRENCY_SYMBOLS) {
    if (text.startsWith(symbol)) {
      text = text.slice(symbol.length).trim();
      break;
    }
  }
  if (text === "") return { ok: false, reason: "empty" };
  if (text.startsWith("-")) {
    if (negative) return { ok: false, reason: "invalid" };
    negative = true;
    text = text.slice(1).trim();
  } else if (text.startsWith("+")) {
    if (negative) return { ok: false, reason: "invalid" };
    text = text.slice(1).trim();
  }
  if (text === "" || text.includes("-") || text.includes("+")) {
    return { ok: false, reason: "invalid" };
  }

  const parts = text.split(".");
  if (parts.length > 2) return { ok: false, reason: "invalid" };
  const integerPart = parts[0] ?? "";
  const fractionPart = parts[1];
  if (integerPart === "" && (fractionPart === undefined || fractionPart === "")) {
    return { ok: false, reason: "invalid" };
  }

  let integerDigits = integerPart;
  if (integerDigits.includes(",")) {
    const groups = integerDigits.split(",");
    if (groups.some((group) => group === "")) return { ok: false, reason: "invalid" };
    if (groups[0].length === 0 || groups[0].length > 3) return { ok: false, reason: "invalid" };
    if (groups.slice(1).some((group) => group.length !== 3)) {
      return { ok: false, reason: "invalid" };
    }
    integerDigits = groups.join("");
  }
  if (integerDigits === "") integerDigits = "0";
  if (!/^[0-9]+$/.test(integerDigits)) return { ok: false, reason: "invalid" };

  const fraction = fractionPart ?? "";
  if (!/^[0-9]*$/.test(fraction)) return { ok: false, reason: "invalid" };
  if (fraction.length > exponent) {
    // Extra zeroes are allowed and exact; any other digit would need rounding.
    if (
      fraction
        .slice(exponent)
        .split("")
        .some((digit) => digit !== "0")
    ) {
      return { ok: false, reason: "precision" };
    }
  }
  const scaledFraction = fraction.slice(0, exponent).padEnd(exponent, "0");
  let minor = BigInt(`${integerDigits}${scaledFraction}`);
  if (negative) minor = -minor;
  if (minor < -BigInt(MONEY_MINOR_LIMIT) || minor > BigInt(MONEY_MINOR_LIMIT)) {
    return { ok: false, reason: "range" };
  }
  return { ok: true, minor: Number(minor) };
}
