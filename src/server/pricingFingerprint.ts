import { hash } from 'node:crypto'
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
import { savedRosterPriceInput } from '../shared/rosterPriceInput'
import nativeUnits from '../shared/vsNativeUnits.json' with { type: 'json' }

/**
 * Bump with any change to how a list's points, legality verdict or unit loadouts are computed from the same input, so
 * summaries stored the old way stop answering.
 */
export const ASSESSMENT_VERSION = 10

/**
 * Covers everything pricing reads of a list; keys are hashed in the order the input holds them, never sorted, because
 * pricing breaks ties by the order of a pick's `spreads`.
 */
export const pricingFingerprint = (
  roster: Parameters<typeof savedRosterPriceInput>[0] & { pointsBudget?: number | null },
  revision: string | null,
) =>
  hash(
    'sha256',
    JSON.stringify([ASSESSMENT_VERSION, savedRosterPriceInput(roster), roster.catalogueId, roster.pointsBudget ?? null, revision]),
    'base64url',
  )

/**
 * Includes `every` rules version's revision because a pick kept in the earlier version it was saved in is priced there,
 * and it moves when a version stops being the default; null without both, when nothing is stored.
 */
export const priceRevision = (prices: string | null, every: string | null) =>
  prices && every ? `${ASSESSMENT_VERSION}:${prices}:${every}` : null

/**
 * A corrected map moves no prices revision, so the maps that ship with the code and decide what picks are, whether they
 * may be fielded and their names move this instead; `pricingFingerprint.test.ts` fails on a map neither this nor
 * `pricesRevisionOf` hashes.
 */
const ID_MAPS = hash(
  'sha256',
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
  'base64url',
)

/**
 * Stops answering at a points update, a corrected map, and once its rules version is an earlier one; null with no
 * `revision`, when the roster is priced but never stored.
 */
export const currentFingerprint = (roster: Parameters<typeof pricingFingerprint>[0], revision: string | null) =>
  revision === null ? null : pricingFingerprint(roster, `${revision}:${ID_MAPS}`)

/**
 * `battle_changes` moves with every change to the log that holds everything pricing reads, so the army's stored summary
 * is matched from the battle feed's digest without reading the log or picks; null with no `revision`, when it is never
 * stored.
 */
export const playedFingerprint = (army: { revision: number; catalogueId: string }, revision: string | null) =>
  revision === null ? null : hash('sha256', JSON.stringify(['played', army.revision, ID_MAPS, army.catalogueId, revision]), 'base64url')
