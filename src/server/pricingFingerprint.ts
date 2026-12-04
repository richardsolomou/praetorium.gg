import { createHash } from 'node:crypto'
import { pricingCatalogueId } from '../core/armySummaries'
import { savedRosterPriceInput } from '../shared/pricing'

/**
 * The version of what a list's assessment means: its points, its legality verdict and its units' loadouts. Bump it with any
 * change to how those are computed from the same input, so stored summaries made the old way stop answering.
 */
export const ASSESSMENT_VERSION = 1

/**
 * A hash of everything pricing and its verdict read of a list: the price input, the catalogue it folds onto, the points
 * budget the verdict checks and `revision`, what that catalogue prices from (`pricesRevision`, or a revision that moves
 * whenever it does), under `ASSESSMENT_VERSION`. Lists with one fingerprint price alike, so it keys their prices. Keys
 * are hashed in the order the input holds them, never sorted: pricing breaks ties by the order of a pick's `spreads`,
 * so two orders can price apart, and an order that changes nothing costs only a miss.
 */
export const pricingFingerprint = (
  roster: Parameters<typeof savedRosterPriceInput>[0] & { pointsBudget?: number | null },
  revision: string | null,
) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        ASSESSMENT_VERSION,
        savedRosterPriceInput(roster),
        pricingCatalogueId(roster.catalogueId),
        roster.pointsBudget ?? null,
        revision,
      ]),
    )
    .digest('base64url')
