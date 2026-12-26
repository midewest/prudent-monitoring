import { validateRepayment } from "@/lib/calculations";
import { parseDecimal } from "@/lib/decimal";

/**
 * Reads a typed repayment, as an exact decimal string, against the balance it was entered against.
 * The form uses it before asking for confirmation, and the server action checks it again.
 */
export function readRepayment(typed: string, outstanding: number): { amount: string; error?: never } | { amount?: never; error: string } {
  const amount = parseDecimal(typed, 2);
  if (amount === null) return { error: "Enter an amount such as 5,000,000 or 5,000,000.50." };
  const error = validateRepayment({ amount: Number(amount), outstanding });
  return error ? { error } : { amount };
}
