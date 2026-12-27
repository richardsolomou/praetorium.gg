import { bareBookId } from '../../../src/core/bareBookId'
import path from 'node:path'
import type { Roster } from '../../../src/core/battle'
import type { RosterPick } from '../../../src/core/roster'
import { rosterSnapshot } from '../../../src/core/rosterSnapshot'
import { vsUnitToggles, vsWarlordModel } from '../../../src/core/unitChoices'
import { vsResized } from '../../../src/core/vsDataUnit'
import { catalogueEditionLoaders } from '../../../src/server/catalogueEditions'
import { catalogueDirectory } from '../../../src/server/catalogueIndex'
import { catalogueBaseUrl, fetchCurrentSnapshot, installedSnapshot } from '../../../src/server/catalogueSnapshot'
import type { LoadedCatalogue } from '../../../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../../../src/shared/pricing'
import { unitBattleDetailsIn } from '../../../src/shared/unitBattleDetails'
import { vsDefinitionsOf, vsUnitIdOf } from '../../../src/shared/vsDataBuild'
import { vsFirstPickOf } from '../../../src/shared/vsDataPicks'
import { loadSnapshotWithRules } from '../catalogueSnapshotLoad'
import { PREVIEW_ACCOUNTS, PREVIEW_TOURNAMENT_ROSTERS, type PreviewRoster } from './accounts'

export type PreviewSnapshots = ReadonlyMap<string, Roster>

/** The tournament lists are already as the builder imports them; only the hand-written seeds are fielded as VS Data picks. */
export async function previewSnapshots() {
  const catalogues = await previewCatalogue()
  const fielded = (roster: PreviewRoster) =>
    PREVIEW_TOURNAMENT_ROSTERS.includes(roster) ? roster : fieldedAsVs(roster, catalogues(roster.catalogueId).catalogue)
  return { fielded, snapshots: verifiedSnapshots(catalogues, fielded) }
}

/** Throws where a roster is not legal at the installed catalogue's points. */
export async function assertLegalRosters(rosters: readonly PreviewRoster[]) {
  const catalogues = await previewCatalogue()
  for (const roster of rosters) verifiedSnapshot(catalogues, roster)
}

/**
 * Fields each datasheet the builder adds as a VS Data pick as one, at the seeded size and Warlord, so the seeded lists draw what
 * a new list draws.
 */
function fieldedAsVs(roster: PreviewRoster, catalogue: LoadedCatalogue): PreviewRoster {
  const definitions = vsDefinitionsOf(catalogue)
  if (!definitions) return roster
  const book = bareBookId(roster.catalogueId)
  const list = {
    faction: catalogue.vsRoster?.books[book] ?? '',
    detachments: roster.detachmentIds.flatMap((id) => catalogue.vsRoster?.detachments[id] ?? []),
  }
  const picks = roster.picks.map((pick): RosterPick => {
    if (pick.vs) return pick
    const first = vsFirstPickOf(catalogue, roster, pick.entryId)
    const unit = vsUnitIdOf(catalogue, roster.catalogueId, pick.entryId)
    if (!first || !unit) return pick
    const { models: size, toggles, ...rest } = pick
    const sized = size ? vsResized(definitions, { unit, ...first }, size) : { unit, ...first }
    const warlord = Object.values(toggles ?? {}).some(Boolean) ? vsWarlordModel(definitions, unit, list) : undefined
    const { unit: _unit, models = {}, options = {}, ...held } = sized
    return { ...rest, vs: { ...held, models, options, ...(warlord ? { warlord } : {}) } }
  })
  // The builder names the first character added as Warlord where the seed names none.
  if (picks.some((pick) => pick.vs?.warlord || Object.values(pick.toggles ?? {}).some(Boolean))) return { ...roster, picks }
  const first = picks.findIndex((pick) => {
    const unit = pick.vs && vsUnitIdOf(catalogue, roster.catalogueId, pick.entryId)
    return unit && vsUnitToggles(definitions, { unit, ...pick.vs! }, { roster: list }).length > 0
  })
  if (first < 0) return { ...roster, picks }
  const unit = vsUnitIdOf(catalogue, roster.catalogueId, picks[first]!.entryId)!
  const [toggle] = vsUnitToggles(definitions, { unit, ...picks[first]!.vs! }, { roster: list })
  return { ...roster, picks: picks.map((pick, at) => (at === first ? { ...pick, vs: { ...pick.vs!, warlord: toggle!.key } } : pick)) }
}

async function previewCatalogue() {
  const directory = process.env.CATALOGUE_DIR ? path.resolve(process.env.CATALOGUE_DIR) : catalogueDirectory()
  if (process.env.PRAETORIUM_LOCAL_DEV !== 'true' && !process.env.CATALOGUE_LIVE_DIR && !installedSnapshot(directory))
    await fetchCurrentSnapshot(directory, catalogueBaseUrl(), (message) => console.log(message))
  const base = loadSnapshotWithRules(directory)
  const editions = catalogueEditionLoaders(
    directory,
    () => base.catalogue,
    () => base.rules,
  )
  return (catalogueId: string) => {
    const catalogue = editions.catalogueFor(catalogueId)
    const rules = editions.rulesFor(catalogueId)
    if (!catalogue || !rules) throw new Error(`No catalogue for ${catalogueId}`)
    return { catalogue, rules }
  }
}

type PreviewCatalogues = Awaited<ReturnType<typeof previewCatalogue>>

function verifiedSnapshots(catalogues: PreviewCatalogues, fielded: (roster: PreviewRoster) => PreviewRoster): PreviewSnapshots {
  return new Map(
    // A tournament list plays in no seeded battle, and a points update can take it over its limit, which the builder shows.
    PREVIEW_ACCOUNTS.flatMap((account) => account.rosters)
      .filter((roster) => !PREVIEW_TOURNAMENT_ROSTERS.includes(roster))
      .map(fielded)
      .map((saved) => [saved.id, verifiedSnapshot(catalogues, saved)] as const),
  )
}

function verifiedSnapshot(catalogues: PreviewCatalogues, saved: PreviewRoster): Roster {
  const { catalogue, rules } = catalogues(saved.catalogueId)
  const priced = calculateRosterPrice(
    {
      catalogueId: saved.catalogueId,
      detachmentIds: [...saved.detachmentIds],
      disposition: saved.disposition,
      limit: saved.limit,
      units: saved.picks.map((pick) => ({ ...pick })),
    },
    catalogue,
    rules,
  )
  const error = !priced
    ? 'could not be priced'
    : priced.points > saved.limit
      ? `${priced.points} points exceed its ${saved.limit}-point limit`
      : (priced.detachmentError ?? priced.errors[0]?.message)
  if (!priced || error) throw new Error(`${saved.name} ${error}`)
  return rosterSnapshot(
    { ...saved, detachmentIds: [...saved.detachmentIds], waivedRules: [], picks: saved.picks.map((pick) => ({ ...pick })) },
    priced,
    unitBattleDetailsIn(
      catalogue,
      saved.catalogueId,
      saved.picks.map((pick) => pick.entryId),
    ),
  )
}
