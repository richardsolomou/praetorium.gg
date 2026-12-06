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

/**
 * What a stored price or a finished battle's army's stored summary answers under for a list on a rules version whose
 * prices revision is `prices`: how an assessment is computed, that revision, and `every` rules version's
 * (`everyPricesRevision`), since a pick kept in the earlier version it was saved in is priced there and that revision also
 * moves when a version stops being the default. Null without both, when nothing is stored.
 */
export const priceRevision = (prices: string | null, every: string | null) =>
  prices && every ? `${ASSESSMENT_VERSION}:${prices}:${every}` : null

/**
 * The fingerprint of a finished battle's army: the revision of its battle's log, which holds everything pricing reads of
 * it, the catalogue it prices on and `revision` (`priceRevision`), so it moves whenever its price can. It needs no picks,
 * so the army's stored summary is matched from the battle feed's digest without reading the log. Null with no
 * `revision`, when the army is priced but never stored.
 */
export const playedFingerprint = (army: { revision: number; catalogueId: string }, revision: string | null) =>
  revision === null
    ? null
    : createHash('sha256')
        .update(JSON.stringify(['played', army.revision, pricingCatalogueId(army.catalogueId), revision]))
        .digest('base64url')
