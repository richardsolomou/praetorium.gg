import fs from 'node:fs'
import path from 'node:path'
import rawBooks from '../../catalogue/legacy-ids/books.json' with { type: 'json' }
import rawDetachments from '../../catalogue/legacy-ids/detachments.json' with { type: 'json' }
import rawEnhancements from '../../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import rawOptions from '../../catalogue/legacy-ids/options.json' with { type: 'json' }
import rawShared from '../../catalogue/legacy-ids/options-shared.json' with { type: 'json' }
import rawUnits from '../../catalogue/legacy-ids/units.json' with { type: 'json' }
import type { CatalogueEdition } from '../core/catalogueEdition'
import { remember } from '../core/collections'
import { legacyIdsSchema, legacyOptionsSchema, legacySharedOptionsSchema } from '../core/legacyIds'
import { type VsDataConstruction, vsDataConstructionSchema, vsDataDefinitions } from '../core/vsDataConstruction'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { idsIn, type VsDataIds, type VsPointsIndex, vsPointsIndex } from '../shared/vsDataPoints'
import { frozenNameOf } from '../shared/frozenNames'
import { vsRosterData } from '../shared/vsDataLegality'
import { type VsProfilesIndex, vsProfilesIndex } from '../shared/vsDataProfiles'
import { vsTransportsIndex } from '../shared/vsDataAttachments'
import { type VsRosterWithShell, vsShellOf, vsSwornDatasheets } from '../shared/vsDataShell'
import { type VsCurrent, vsCurrentOf } from '../shared/vsCurrent'
import { type CatalogueComposition, readCatalogueComposition } from './catalogueComposition'
import { definedEntries, legacyImportIds } from './legacyNames'
import { shareRecords } from './sharedJson'

/** The frozen map from each BSData datasheet, or `<book>/<datasheet>`, to its VS Data unit (`catalogue/legacy-ids/units.json`). */
export const legacyUnitIds = legacyIdsSchema.parse(rawUnits).ids

const ids: VsDataIds = {
  books: legacyIdsSchema.parse(rawBooks).ids,
  detachments: legacyIdsSchema.parse(rawDetachments).ids,
  units: legacyUnitIds,
  enhancements: legacyIdsSchema.parse(rawEnhancements).ids,
}

/**
 * The app data build the current update's points snapshot copies unchanged. A snapshot the rules site amends names its
 * release after the build ("data build 995, rules site release 1.7"), and its prices are no app build's.
 */
function appBuildOf(construction: VsDataConstruction): { appBuild?: number } {
  const source = construction.points[0]?.source as { revision?: unknown } | undefined
  const build = typeof source?.revision === 'string' ? /^data build (\d+)$/.exec(source.revision)?.[1] : undefined
  return build ? { appBuild: Number(build) } : {}
}

/**
 * A rules version's VS Data prices, from the construction file its own release keeps beside its summaries in the
 * snapshot `directory` is, or is under for a rules version; null where the snapshot has none.
 */
export function vsPointsIn(directory: string, nameOf: EntryName, editionId?: string): VsPointsIndex | null {
  const found = constructionIn(directory, editionId)
  if (found)
    return {
      ...vsPointsIndex(vsDataDefinitions(found.construction), ids, found.entry.base ? null : found.entry.edition.id, nameOf),
      ...appBuildOf(found.construction),
    }
  // A rules version VS Data folded into another's release keeps its own unit prices,
  // which that release's differ from, but its Detachments cost what that release's do.
  const folded = constructionIn(directory, editionId, true)
  if (!folded) return null
  const { detachments } = vsPointsIndex(vsDataDefinitions(folded.construction), ids, folded.entry.edition.id, nameOf)
  return { books: {}, factions: {}, units: {}, detachments }
}

/**
 * A rules version's VS Data stat lines, attachments and transport capacities, from its own release's construction file,
 * with weapon keywords spelled by `glossary`; null where the snapshot has none, and for a rules version `reads` leaves
 * out. Only the current rules version's are read so far: the earlier releases print many lines otherwise than the
 * catalogue, in both directions.
 */
export function vsProfilesIn(
  directory: string,
  nameOf: EntryName,
  glossary: readonly string[],
  editionId?: string,
  reads: (entry: CatalogueComposition['editions'][number]) => boolean = (entry) => Boolean(entry.base),
): VsProfilesIndex | null {
  const found = constructionIn(directory, editionId)
  if (!found || !reads(found.entry)) return null
  const definitions = vsDataDefinitions(found.construction)
  const edition = found.entry.base ? null : found.entry.edition.id
  return {
    ...vsProfilesIndex(definitions, ids.units, edition, glossary, nameOf),
    transports: vsTransportsIndex(definitions, ids.units, edition),
  }
}

/**
 * The current rules version's VS Data by VS Data's own IDs, from the base release's construction file in the snapshot
 * `directory` and the frozen ID and name maps alone, building no catalogue; null where the snapshot has none.
 */
export function vsCurrentIn(directory: string): VsCurrent | null {
  const rulesVersion = releasedBaseIn(directory)
  const roster = rulesVersion ? vsRosterDefinitionsIn(directory, frozenNameIn(rulesVersion)) : null
  return roster && rulesVersion ? vsCurrentOf(roster, rulesVersion) : null
}

/**
 * Whether a rules version the loader reads is the current one, the snapshot's released base: a load naming no rules
 * version, or one naming the base, as a list's book ID prefixed with it does. A base still in preview is no current one.
 */
export function isCurrentRulesVersion(snapshotDirectory: string, edition?: { id: string }): boolean {
  const base = releasedBaseIn(snapshotDirectory)
  return base !== undefined && (!edition || edition.id === base)
}

/** The ID of the snapshot's base rules version where it is released; undefined while it is in preview, or has none. */
const releasedBaseIn = (directory: string) => {
  const base = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)
  return base?.edition.status === 'released' ? base.edition.id : undefined
}

/** A BSData entry's name in a rules version, or undefined where it names none. */
export type EntryName = (entryId: string) => string | undefined

/**
 * Entry names frozen from the catalogue (`catalogue/legacy-ids/*-names.json`) for the entries the rules version
 * `rulesVersion` defines (`definedEntries`): its own spelling where the freeze keyed one under it, otherwise the
 * base version's, in its newest spelling.
 */
export function frozenNameIn(rulesVersion: string | undefined): EntryName {
  return frozenNameOf(legacyImportIds, rulesVersion ? definedEntries.get(rulesVersion) : undefined, rulesVersion)
}

/** The ID of the base rules version of the snapshot `directory` is. */
export const baseRulesVersionIn = (directory: string) => baseEditionIn(directory)?.id

/** The base rules version of the snapshot `directory` is, which its plain book IDs read as. */
export const baseEditionIn = (directory: string) => readCatalogueComposition(directory)?.editions.find((entry) => entry.base)?.edition

/**
 * The rules version a catalogue loaded from the snapshot `directory` is named for: its own `edition`, else the base one
 * its plain book IDs read as, where the snapshot names one.
 */
export function loadedEditionIn(directory: string, edition?: CatalogueEdition): Pick<LoadedCatalogue, 'edition' | 'servedEdition'> {
  if (edition) return { edition }
  const base = baseEditionIn(directory)
  return base ? { servedEdition: { id: base.id, name: base.name } } : {}
}

/**
 * A rules version's own construction file, or with `folded` the one of the release VS Data folded it into, read from the
 * snapshot `directory` is, or is under for a rules version.
 */
function constructionIn(
  directory: string,
  editionId: string | undefined,
  folded = false,
): { entry: CatalogueComposition['editions'][number]; construction: VsDataConstruction } | null {
  const root = editionId && path.basename(path.dirname(directory)) === 'editions' ? path.resolve(directory, '..', '..') : directory
  const entry = readCatalogueComposition(root)?.editions.find((candidate) =>
    editionId ? candidate.edition.id === editionId : candidate.base,
  )
  if (!entry) return null
  const file = path.join(
    root,
    'summaries',
    `${entry.base || folded ? (entry.summaries ?? entry.edition.id) : entry.edition.id}.construction.json`,
  )
  if (!fs.existsSync(file)) return null
  const construction = vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')))
  for (const records of Object.values(construction.definitions)) shareRecords(records)
  return { entry, construction }
}

// The shell reads the construction file only through its shared takers, so a snapshot with the same ones shares it.
const shells = new Map<string, ReturnType<typeof vsShellOf>>()

const sharedOptions = legacySharedOptionsSchema.parse(rawShared).options

/** The VS Data options `options-shared.json` lists for each choice they take, under which `vsShellOf` also files it. */
function takersIn(construction: VsDataConstruction) {
  const takers: Record<string, string[]> = {}
  for (const [option, { data }] of Object.entries(construction.definitions['roster-option'] ?? {}))
    for (const choice of (data.choices ?? []) as string[]) if (sharedOptions[option]?.includes(choice)) (takers[choice] ??= []).push(option)
  return takers
}

const legacyAllegiances = legacyIdsSchema.parse(rawUnits).allegiances ?? {}

/**
 * A rules version's roster definitions and points: what VS Data's checker reads of a list and what a VS pick is built and
 * priced from, with the datasheets sworn to one god there, and the current version's shell (`vsShellOf`), the only one
 * the options map covers.
 */
export function vsRosterDefinitionsIn(directory: string, nameOf: EntryName, editionId?: string): VsRosterWithShell | null {
  const found = constructionIn(directory, editionId)
  if (!found) return null
  const edition = found.entry.base ? null : found.entry.edition.id
  const data = vsRosterData(found.construction, ids, edition, nameOf)
  const allegiances = vsSwornDatasheets(Object.fromEntries(idsIn(ids.units, edition)), legacyAllegiances)
  const takers = found.entry.base ? takersIn(found.construction) : undefined
  const shell =
    takers &&
    remember(shells, JSON.stringify(takers), () =>
      vsShellOf(legacyOptionsSchema.parse(rawOptions).units, takers, (optionId) => legacyImportIds.entryNames.get(optionId)?.at(-1)),
    )
  return {
    ...data,
    rulesVersion: found.entry.edition.id,
    ...shell,
    ...(Object.keys(allegiances).length ? { allegiances } : {}),
  }
}
