import { createHash } from 'node:crypto'
import editionMigrations from '../../catalogue/edition-migrations.json' with { type: 'json' }
import bookDatasheets from '../../catalogue/legacy-ids/book-datasheets.json' with { type: 'json' }
import bookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
import bsdataRecords from '../../catalogue/legacy-ids/bsdata-records.json' with { type: 'json' }
import datasheetNames from '../../catalogue/legacy-ids/datasheet-names.json' with { type: 'json' }
import detachmentNames from '../../catalogue/legacy-ids/detachment-names.json' with { type: 'json' }
import entryNames from '../../catalogue/legacy-ids/entry-names.json' with { type: 'json' }
import sharedOptions from '../../catalogue/legacy-ids/options-shared.json' with { type: 'json' }
import retiredIds from '../../catalogue/retired-ids.json' with { type: 'json' }
import rosterMigrations from '../../catalogue/roster-migrations.json' with { type: 'json' }
import { savedRosterPriceInput } from '../shared/pricing'
import nativeUnits from '../shared/vsNativeUnits.json' with { type: 'json' }

/**
 * The version of what a list's assessment means: its points, its legality verdict and its units' loadouts. Bump it with any
 * change to how those are computed from the same input, so stored summaries made the old way stop answering.
 */
export const ASSESSMENT_VERSION = 10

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
    .update(JSON.stringify([ASSESSMENT_VERSION, savedRosterPriceInput(roster), roster.catalogueId, roster.pointsBudget ?? null, revision]))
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
 * A hash of the maps that ship with the code, not with any rules version's prices, and decide what a list's picks are,
 * whether it may field them and what they are called: those that rename retired and moved IDs, which a finished battle's
 * army's copy (`playedCopy`) reads too, the datasheets each book offers, the units built as VS Data's, the options and
 * rule records BSData IDs stand for, and the frozen names. A corrected map moves no prices revision; this moves instead.
 * `pricesRevisionOf` hashes the other maps pricing reads, and `pricingFingerprint.test.ts` fails on one neither does.
 */
const ID_MAPS = createHash('sha256')
  .update(
    JSON.stringify([
      retiredIds,
      rosterMigrations,
      editionMigrations,
      bookNames,
      bookDatasheets,
      nativeUnits,
      sharedOptions,
      bsdataRecords,
      datasheetNames,
      detachmentNames,
      entryNames,
    ]),
  )
  .digest('base64url')

/**
 * What a roster's stored summary is kept under while its rules version is the current one: its pricing input, `revision`
 * (`priceRevision`) and the maps above, so a row stops answering at a points update, a corrected map, and once its version
 * is an earlier one. Null with no `revision`, when the roster is priced but never stored.
 */
export const currentFingerprint = (roster: Parameters<typeof pricingFingerprint>[0], revision: string | null) =>
  revision === null ? null : pricingFingerprint(roster, `${revision}:${ID_MAPS}`)

/**
 * The fingerprint of a finished battle's army: its battle's `battle_changes` revision, which moves with every change to the
 * log that holds everything pricing reads of it, a removed command's included, the maps its copy reads that log through,
 * the catalogue it prices on and `revision` (`priceRevision`), so it moves whenever its price can. It needs no picks, so the army's stored summary is matched from the battle feed's digest without
 * reading the log. Null with no `revision`, when the army is priced but never stored.
 */
export const playedFingerprint = (army: { revision: number; catalogueId: string }, revision: string | null) =>
  revision === null
    ? null
    : createHash('sha256')
        .update(JSON.stringify(['played', army.revision, ID_MAPS, army.catalogueId, revision]))
        .digest('base64url')
