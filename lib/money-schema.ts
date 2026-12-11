import { z } from "zod";

/** Largest value a decimal(10, 2) column holds. */
const MAX_AMOUNT = 99_999_999.99;

/** Anything smaller is rounded to 0.00 by a two-decimal column. */
const SMALLEST_POSITIVE = 0.005;

/** Plain decimal notation only: no sign, exponent, separators or whitespace. */
const DECIMAL = /^(\d+(\.\d+)?|\.\d+)$/;

/**
 * A money amount from a request body, as a number or a decimal string, returned
 * as the string the database's decimal columns take. Rejects anything Postgres
 * would refuse or that makes no sense as a price: negatives, text, overflow.
 */
export function moneySchema(options: { positive?: boolean } = {}) {
  const inRange = (value: number) =>
    Number.isFinite(value) && value <= MAX_AMOUNT && value >= (options.positive ? SMALLEST_POSITIVE : 0);
  const message = options.positive ? "Enter an amount greater than zero." : "Enter an amount of zero or more.";

  return z
    .union([z.number(), z.string().regex(DECIMAL, message)])
    .refine((value) => inRange(Number(value)), { message })
    .transform(String);
}
