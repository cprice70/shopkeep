/** A plain amount such as "14.50" or "14": digits with at most two decimals, no sign or symbol. */
export function isMoney(value: string): boolean {
  return /^\d+(\.\d{1,2})?$/.test(value.trim());
}

/** A whole number, zero or more, written with digits only. */
export function isWholeNumber(value: string): boolean {
  return /^\d+$/.test(value.trim());
}
