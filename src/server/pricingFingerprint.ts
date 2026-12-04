import { createHash } from 'node:crypto'
import { pricingCatalogueId } from '../core/armySummaries'
import { savedRosterPriceInput } from '../shared/pricing'

/**
 * A hash of everything pricing and its verdict read of a list: the price input, the catalogue it folds onto and the points
 * budget the verdict checks. Lists with one fingerprint price alike on one catalogue revision, so it keys their prices.
 */
export const pricingFingerprint = (roster: Parameters<typeof savedRosterPriceInput>[0] & { pointsBudget?: number | null }) =>
  createHash('sha256')
    .update(JSON.stringify([savedRosterPriceInput(roster), pricingCatalogueId(roster.catalogueId), roster.pointsBudget ?? null]))
    .digest('base64url')
