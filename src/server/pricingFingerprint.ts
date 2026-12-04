import { createHash } from 'node:crypto'
import { pricingCatalogueId } from '../core/armySummaries'
import { savedRosterPriceInput } from '../shared/pricing'

/**
 * The version of what a list's assessment means: its points, its legality verdict and its units' loadouts. Bump it with any
 * change to how those are computed from the same input, so stored summaries made the old way stop answering.
 */
export const ASSESSMENT_VERSION = 1

/** A value with every object's keys sorted, so two inputs that differ only in key order serialise alike; arrays keep their order. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
            .map(([key, entry]) => [key, canonical(entry)]),
        )
      : value

/**
 * A hash of everything pricing and its verdict read of a list: the price input, the catalogue it folds onto and the points
 * budget the verdict checks, under `ASSESSMENT_VERSION`. Lists with one fingerprint price alike on one catalogue revision,
 * so it keys their prices.
 */
export const pricingFingerprint = (roster: Parameters<typeof savedRosterPriceInput>[0] & { pointsBudget?: number | null }) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        canonical([ASSESSMENT_VERSION, savedRosterPriceInput(roster), pricingCatalogueId(roster.catalogueId), roster.pointsBudget ?? null]),
      ),
    )
    .digest('base64url')
