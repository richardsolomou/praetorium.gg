import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import rawBooks from '../../catalogue/legacy-ids/books.json' with { type: 'json' }
import rawDetachments from '../../catalogue/legacy-ids/detachments.json' with { type: 'json' }
import rawEnhancements from '../../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import rawOptions from '../../catalogue/legacy-ids/options.json' with { type: 'json' }
import rawShared from '../../catalogue/legacy-ids/options-shared.json' with { type: 'json' }
import rawUnits from '../../catalogue/legacy-ids/units.json' with { type: 'json' }
import type { CatalogueEdition } from '../core/catalogueEdition'
import { remember } from '../core/collections'
import { legacyIdsSchema, legacyOptionsSchema, legacySharedOptionsSchema } from '../core/legacyIds'
import { type VsDataConstruction, vsDataConstructionSchema, vsDataDefinitions, vsDataRecordsSchema } from '../core/vsDataConstruction'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { idsIn, type VsDataIds, type VsPointsIndex, vsPointsIndex } from '../shared/vsDataPoints'
import { frozenNameOf } from '../shared/frozenNames'
import { vsRosterDataSteps } from '../shared/vsDataLegality'
import { type VsProfilesIndex, vsProfilesIndex } from '../shared/vsDataProfiles'
import { vsTransportsIndex } from '../shared/vsDataAttachments'
import { type VsRosterWithShell, vsShellOf, vsSwornDatasheets } from '../shared/vsDataShell'
import { type VsCurrent, vsCurrentOf } from '../shared/vsCurrent'
import { type CatalogueComposition, readCatalogueComposition } from './catalogueComposition'
import { definedEntries, legacyImportIds } from './legacyNames'
import { shareRecordsSteps } from './sharedJson'
import { completeSteps, type Steps } from '../shared/steps'

/** Keyed by BSData datasheet or `<book>/<datasheet>`. */
export const legacyUnitIds = legacyIdsSchema.parse(rawUnits).ids

const frozenEnhancements = legacyIdsSchema.parse(rawEnhancements)
const ids: VsDataIds = {
  books: legacyIdsSchema.parse(rawBooks).ids,
  detachments: legacyIdsSchema.parse(rawDetachments).ids,
  units: legacyUnitIds,
  enhancements: frozenEnhancements.ids,
  retiredEnhancements: frozenEnhancements.retired ?? {},
}

/**
 * `directory` is the snapshot, or is under it for a rules version; null where the snapshot has no construction file.
 */
export function vsPointsIn(
  directory: string,
  nameOf: EntryName,
  editionId?: string,
  constructionIn = constructionReader(),
): VsPointsIndex | null {
  const found = constructionIn(directory, editionId)
  if (found) return vsPointsIndex(vsDataDefinitions(found.construction), ids, found.entry.base ? null : found.entry.edition.id, nameOf)
  // A rules version VS Data folded into another's release keeps its own unit prices,
  // which that release's differ from, but its Detachments cost what that release's do.
  const folded = constructionIn(directory, editionId, true)
  if (!folded) return null
  const { detachments } = vsPointsIndex(vsDataDefinitions(folded.construction), ids, folded.entry.edition.id, nameOf)
  return { books: {}, factions: {}, units: {}, detachments }
}

/**
 * Weapon keywords are spelled by `glossary`; null where the snapshot has none, and for a rules version `reads` leaves
 * out, since the earlier releases print many lines otherwise than the catalogue.
 */
export function vsProfilesIn(
  directory: string,
  nameOf: EntryName,
  glossary: readonly string[],
  editionId: string | undefined,
  constructionIn: ReturnType<typeof constructionReader>,
  reads: (entry: ConstructionEntry) => boolean = (entry) => Boolean(entry.base),
): VsProfilesIndex | null {
  const found = constructionIn(directory, editionId)
  if (!found || !reads(found.entry)) return null
  const definitions = vsDataDefinitions(found.construction)
  const edition = found.entry.base ? null : found.entry.edition.id
  return {
    ...vsProfilesIndex(definitions, ids.units, edition, glossary, nameOf, Object.fromEntries(idsIn(ids.books, edition))),
    transports: vsTransportsIndex(definitions, ids.units, edition),
  }
}

/**
 * From the release's construction file and the frozen ID and name maps alone, building no catalogue; null where the
 * snapshot has none.
 */
export function vsCurrentIn(directory: string): VsCurrent | null {
  const rulesVersion = baseRulesVersionIn(directory)
  const roster = rulesVersion ? vsRosterDefinitionsIn(directory, frozenNameIn(rulesVersion)) : null
  return roster && rulesVersion ? vsCurrentOf(roster, rulesVersion) : null
}

/** Undefined where the ID names no entry. */
export type EntryName = (entryId: string) => string | undefined

/**
 * Only for the entries the rules version defines (`definedEntries`): its own spelling where the freeze keyed one,
 * otherwise the base version's newest.
 */
export function frozenNameIn(rulesVersion: string | undefined): EntryName {
  return frozenNameOf(legacyImportIds, rulesVersion ? definedEntries.get(rulesVersion) : undefined, rulesVersion)
}

export const baseRulesVersionIn = (directory: string) => baseEditionIn(directory)?.id

/** Plain book IDs read as the base rules version. */
export const baseEditionIn = (directory: string) => readCatalogueComposition(directory)?.editions.find((entry) => entry.base)?.edition

/** Falls back to the base rules version, which its plain book IDs read as. */
export function loadedEditionIn(directory: string, edition?: CatalogueEdition): Pick<LoadedCatalogue, 'edition' | 'servedEdition'> {
  if (edition) return { edition }
  const base = baseEditionIn(directory)
  return base ? { servedEdition: { id: base.id, name: base.name } } : {}
}

type ConstructionEntry = Pick<CatalogueComposition['editions'][number], 'base' | 'summaries'> & { edition: { id: string } }

/** A release line's ID, as `summaries/<id>.construction.json` names its file. */
const RELEASE_LINE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const constructionPartsSchema = vsDataConstructionSchema.extend({ definitions: z.record(z.string(), z.unknown()) })

/** Shares its records with the other releases read so far. */
function* constructionSteps(file: string): Steps<VsDataConstruction> {
  const content = fs.readFileSync(file)
  yield
  const text = content.toString('utf8')
  yield
  const json: unknown = JSON.parse(text)
  yield
  // The definitions are nearly all of the file, so they are checked a kind at a time.
  const parts = constructionPartsSchema.parse(json)
  const definitions: VsDataConstruction['definitions'] = {}
  for (const [kind, records] of Object.entries(parts.definitions)) {
    yield
    definitions[kind] = vsDataRecordsSchema.parse(records)
    yield
    yield* shareRecordsSteps(definitions[kind])
  }
  return { ...parts, definitions }
}

/**
 * With `folded`, the file of the release VS Data folded this version into; a retired version no composition entry names
 * still reads its own where the snapshot pins its release (`summaries.earlier`), so a saved pick holding its VS IDs is
 * built as it was.
 */
function constructionFileIn(
  directory: string,
  editionId: string | undefined,
  folded = false,
): { entry: ConstructionEntry; file: string } | null {
  const root = editionId && path.basename(path.dirname(directory)) === 'editions' ? path.resolve(directory, '..', '..') : directory
  const named = readCatalogueComposition(root)?.editions.find((candidate) =>
    editionId ? candidate.edition.id === editionId : candidate.base,
  )
  // The ID comes from a saved pick, so it is checked before it names a file.
  const entry: ConstructionEntry | undefined =
    named ?? (editionId && !folded && RELEASE_LINE.test(editionId) ? { edition: { id: editionId } } : undefined)
  if (!entry) return null
  const file = path.join(
    root,
    'summaries',
    `${entry.base || folded ? (entry.summaries ?? entry.edition.id) : entry.edition.id}.construction.json`,
  )
  return fs.existsSync(file) ? { entry, file } : null
}

/** Each file is parsed once however many reads of it one load makes. */
export function constructionReader(constructions = new Map<string, VsDataConstruction>()) {
  return (directory: string, editionId: string | undefined, folded = false) => {
    const found = constructionFileIn(directory, editionId, folded)
    if (!found) return null
    return { entry: found.entry, construction: remember(constructions, found.file, () => completeSteps(constructionSteps(found.file))) }
  }
}

export function* constructionReaderSteps(directory: string, editionId: string | undefined): Steps<ReturnType<typeof constructionReader>> {
  const found = constructionFileIn(directory, editionId)
  return constructionReader(new Map(found ? [[found.file, yield* constructionSteps(found.file)]] : []))
}

// The shell reads the construction file only through its shared takers, so a snapshot with the same ones shares it.
const shells = new Map<string, ReturnType<typeof vsShellOf>>()

const sharedOptions = legacySharedOptionsSchema.parse(rawShared).options

/** Listed for each choice they take, under which `vsShellOf` also files it. */
function takersIn(construction: VsDataConstruction) {
  const takers: Record<string, string[]> = {}
  for (const [option, { data }] of Object.entries(construction.definitions['roster-option'] ?? {}))
    for (const choice of (data.choices ?? []) as string[]) if (sharedOptions[option]?.includes(choice)) (takers[choice] ??= []).push(option)
  return takers
}

const legacyAllegiances = legacyIdsSchema.parse(rawUnits).allegiances ?? {}

/**
 * What VS Data's checker reads of a list and a VS pick is built and priced from; only the current version has a shell
 * (`vsShellOf`), as the options map covers no other.
 */
export function vsRosterDefinitionsIn(...args: Parameters<typeof vsRosterDefinitionsSteps>): VsRosterWithShell | null {
  return completeSteps(vsRosterDefinitionsSteps(...args))
}

/** `vsRosterDefinitionsIn`, a step at a time from reading the construction file on. */
export function* vsRosterDefinitionsSteps(
  directory: string,
  nameOf: EntryName,
  editionId?: string,
  constructionIn?: ReturnType<typeof constructionReader>,
): Steps<VsRosterWithShell | null> {
  const found = (constructionIn ?? (yield* constructionReaderSteps(directory, editionId)))(directory, editionId)
  if (!found) return null
  yield
  return yield* rosterDefinitionsSteps(found, nameOf)
}

function* rosterDefinitionsSteps(
  { entry, construction }: { entry: ConstructionEntry; construction: VsDataConstruction },
  nameOf: EntryName,
): Steps<VsRosterWithShell> {
  const edition = entry.base ? null : entry.edition.id
  const data = yield* vsRosterDataSteps(construction, ids, edition, nameOf)
  yield
  const allegiances = vsSwornDatasheets(Object.fromEntries(idsIn(ids.units, edition)), legacyAllegiances)
  const takers = entry.base ? takersIn(construction) : undefined
  const shell =
    takers &&
    remember(shells, JSON.stringify(takers), () =>
      vsShellOf(legacyOptionsSchema.parse(rawOptions).units, takers, (optionId) => legacyImportIds.entryNames.get(optionId)?.at(-1)),
    )
  return {
    ...data,
    rulesVersion: entry.edition.id,
    ...shell,
    ...(Object.keys(allegiances).length ? { allegiances } : {}),
  }
}
