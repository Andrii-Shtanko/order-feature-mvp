/**
 * Minor-unit price boundary helpers.
 *
 * Storage (products.prices JSONB) keeps integer minor units (pence/cents);
 * the pricing engine, DTOs, and the UI keep two-decimal major units. These
 * pure helpers are the only conversion points, so every boundary crossing is
 * explicit and unit-tested.
 */

/**
 * Converts a stored minor-unit price to the major-unit number the pricing
 * engine and DTOs expect. Returns null for a value that is not a valid
 * non-negative integer minor-unit amount — callers turn that into the
 * REQ-06/07 line data error.
 */
export function minorUnitsToMajor(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value / 100;
}

/**
 * Converts a major-unit amount (always already 2 dp from the pricing
 * engine) back to integer minor units. Inverse of `minorUnitsToMajor`;
 * used by tests and any future write-side seam.
 */
export function majorUnitsToMinor(value: number): number {
  return Math.round(value * 100);
}
