const LABEL_PATTERN = /^[A-Z]+$/;

/**
 * Largest label sequence index that may be issued. Kept one below
 * Number.MAX_SAFE_INTEGER so that incrementing the ledger counter
 * (nextLabelIndex) always changes its value exactly; at 2^53 the
 * increment would silently stall and reissue the same label.
 */
export const MAX_LABEL_INDEX = Number.MAX_SAFE_INTEGER - 1;

/**
 * Converts a label sequence index to its display label.
 * 0 -> 'A', ..., 25 -> 'Z', 26 -> 'AA', 27 -> 'AB', ...
 * The conversion is deterministic and never reuses an earlier label
 * for a larger index.
 */
export function labelForIndex(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index > MAX_LABEL_INDEX) {
    throw new RangeError(`Label index out of range: ${index}`);
  }
  let n = index + 1;
  let label = '';
  while (n > 0) {
    const remainder = (n - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

/**
 * Inverse of labelForIndex. Returns -1 when the label is not a valid
 * sequence label (a non-empty run of uppercase A-Z).
 */
export function indexForLabel(label: string): number {
  if (!LABEL_PATTERN.test(label)) {
    return -1;
  }
  let n = 0;
  for (const ch of label) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

/**
 * Whether the given value is a well-formed sequence label.
 */
export function isValidLabel(label: unknown): label is string {
  return typeof label === 'string' && LABEL_PATTERN.test(label);
}
