/** Digits, with optional thousands commas. "1,5" is refused rather than read as 15. */
const NUMBER = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;

/** Reads a typed number as an exact decimal string, or null. The database stores decimals exactly. */
export function parseDecimal(typed: string, places: number): string | null {
  const text = typed.replace(/[\s₦]/g, "");
  if (!NUMBER.test(text)) return null;
  const [whole, fraction = ""] = text.replaceAll(",", "").split(".");
  const digits = whole.replace(/^0+(?=\d)/, "");
  if (digits.length > 12 || fraction.length > places) return null;
  return fraction ? `${digits}.${fraction}` : digits;
}
