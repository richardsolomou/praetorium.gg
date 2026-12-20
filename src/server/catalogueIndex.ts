import { hash } from 'node:crypto'
import { absentAbilitiesFor, compactReleaseIn, withoutAbsentAbilities } from './absentAbilities'
import { definitionTexts } from './definitionTexts'
import { textOfFactsKey, type TextFacts } from '../core/textFacts'
import { vsDataTextFacts } from './vsDataEffects'
import fs from 'node:fs'
import path from 'node:path'
import { buildIndex, type CatalogueFile, editionCatalogueFiles } from '../core/catalogue'
import type { CatalogueEdition } from '../core/catalogueEdition'
import { catalogueReferencePolicySchema, datacardExclusions } from '../core/catalogueReferencePolicy'
import { noDatacards } from '../shared/datacards'
import { remember } from '../core/collections'
import {
  baseRulesVersionIn,
  frozenNameIn,
  legacyUnitIds,
  loadedEditionIn,
  vsPointsIn,
  vsProfilesIn,
  vsRosterDefinitionsIn,
} from './vsDataPoints'
import { vsCurrentOf } from '../shared/vsCurrent'
import { baseSizesByEntry } from '../shared/vsDataBaseSizes'
import { idsIn } from '../shared/vsDataPoints'
import { readSharedJson } from './sharedJson'
import { type LoadedCatalogue, catalogueFromIndex, treelessCatalogue } from '../shared/catalogueIndex'
import type { VsRosterData } from '../shared/vsDataLegality'
import { completeSteps, type Steps } from '../shared/steps'
import { liveCatalogueRevision } from './liveCatalogue'
import { readRevisions } from './catalogueSources'
const NO_FACTS: TextFacts = { combat: null }

export function catalogueDirectory(dataDirectory = process.env.DATA_DIR ?? '/data') {
  const live = liveCatalogueRevision()
  return live ? path.join(live.directory, 'catalogue') : (process.env.CATALOGUE_DIR ?? path.join(path.resolve(dataDirectory), 'catalogue'))
}
export function loadCatalogue(
  directory = catalogueDirectory(),
  edition?: CatalogueEdition,
  options?: { snapshotDirectory?: string },
): LoadedCatalogue | null {
  return completeSteps(loadCatalogueSteps(directory, edition, options))
}

export function* loadCatalogueSteps(
  directory = catalogueDirectory(),
  edition?: CatalogueEdition,
  {
    /** The snapshot holding every rules version's VS Data release, which a rules version's own folder does not. */
    snapshotDirectory = directory,
  }: { snapshotDirectory?: string } = {},
): Steps<LoadedCatalogue | null> {
  const definitions = path.join(directory, 'definitions')
  const revisionFile = path.join(directory, 'revision.json')
  if (!fs.existsSync(revisionFile)) return null

  const revision = readRevisions(directory)
  // A snapshot built from VS Data alone pins no BSData tree: its rules version is read from its release.
  if (!revision.definitions || !fs.existsSync(definitions))
    return yield* treelessCatalogueSteps(directory, revision, edition, snapshotDirectory)

  const strings = new Map<string, string>()
  const read: { file: CatalogueFile; path: string }[] = []
  for (const name of fs.readdirSync(definitions).filter((entry) => entry.endsWith('.json'))) {
    read.push({ file: readSharedJson(path.join(definitions, name), strings) as CatalogueFile, path: path.join(definitions, name) })
    yield
  }
  if (!read.length) return null
  // An ability VS Data marks absent from this rules version's datasheets is hidden there, and one it retires with no
  // successor everywhere, so no view or calculation shows it.
  const absent = absentAbilitiesFor(directory, edition?.id)
  const visible = withoutAbsentAbilities(
    read.map((entry) => entry.file),
    absent.profiles,
    absent.names,
    absent.retired,
  )
  for (const [at, entry] of read.entries()) entry.file = visible[at]!

  // The catalogue reads its rules texts as tokens, as a device's catalogue does, and no text's words.
  const texts = definitionTexts(read)
  yield
  const revisionId = catalogueRevision({ ...revision, ...(edition ? { edition: edition.id } : {}) })
  const policyFile = path.join(directory, 'reference-policy.json')
  const policy = fs.existsSync(policyFile) ? catalogueReferencePolicySchema.parse(JSON.parse(fs.readFileSync(policyFile, 'utf8'))) : null
  const files = texts.files.map(({ file }) => file)
  const selected = edition ? editionCatalogueFiles(files, edition) : files
  const index = buildIndex(selected, revisionId)
  yield
  const release = compactReleaseIn(directory, edition?.id)
  const names = frozenNameIn(edition?.id ?? baseRulesVersionIn(snapshotDirectory))
  const vsRoster = vsRosterDefinitionsIn(directory, names, edition?.id) ?? undefined
  yield
  const ownTexts: LoadedCatalogue = {
    // The catalogue reads no Game Datacards card: its rules and sheets are VS Data's and the definitions'.
    ...catalogueFromIndex(index, selected, noDatacards(), vsRoster),
    definitions: texts,
    keywords: Object.values(release?.keywords ?? {}),
    // Each datasheet's base is its VS Data unit's, joined as its stat lines are, by the frozen units map too.
    ...(release?.units
      ? { baseSizes: baseSizesByEntry({ units: release.units, entries: release.entries }, idsIn(legacyUnitIds, edition?.id ?? null)) }
      : {}),
    ...(policy ? { datacardExcludedCatalogueIds: datacardExclusions(policy.datacardExcludedCatalogueIds, edition) } : {}),
    ...loadedEditionIn(snapshotDirectory, edition),
  }
  yield
  // What every rule does is read from VS Data's effect blocks, where the snapshot keeps them; a text joining no record
  // VS Data has read takes no part in anything the rules read.
  const effects = vsDataTextFacts(snapshotDirectory, edition?.id, texts)
  if (vsRoster && effects) Object.assign(vsRoster, { facts: effects.records(), abilities: effects.abilities() })
  yield
  const readFacts = new Map<string, TextFacts | undefined>()
  // A rule or profile's facts by its id are those of the record its id joins, as a device joins it; one printing several
  // texts is read by each text's token. One whose id joins
  // no record VS Data has read has none of a record's facts, whatever record its words join. Where the datasheets it sits
  // on are different records, as a Damaged profile several Land Raiders share, it has those of none of them by its id
  // alone, and each datasheet's by its id on that datasheet (`sheetHolderFactsKey`).
  const heldFactsOf = (key: string) => {
    const slash = key.indexOf('/')
    const sheet = slash < 0 ? undefined : key.slice(0, slash)
    const id = key.slice(slash + 1)
    const held = texts.held?.(id)
    const [text, ...others] = new Set(held?.texts)
    if (!held || !text || others.length) return undefined
    const record = effects!.held({ id, within: held.within })
    if (sheet === undefined) return factsOf(text, record)
    // The frozen map's row is its record on that datasheet, whatever its id's alias joins (`vsDataRecordOfBsdata`); a row
    // frozen as no record has none, which the id's own facts must not stand in for.
    const row = effects!.onSheet(id, sheet)
    if (row !== undefined) return factsOf(text, row ?? undefined)
    // The datasheet a reader names, which the frozen map files a shared profile under though it sits in a shared entry.
    if (record) return undefined
    const own = effects!.held({ id, within: [sheet] })
    return own && factsOf(text, own)
  }
  const factsOf = (key: string, recorded: TextFacts | undefined) => {
    // A text's facts for one rule or profile holding it are recorded only where its holders read differently.
    const text = textOfFactsKey(key)
    if (!recorded && text !== key) return undefined
    const facts = recorded ?? NO_FACTS
    // TODO(vs-data#391): a text whose words restore wounds or models that VS Data types no heal for is healing the
    // simulator leaves out, which it names, rather than none.
    return facts.recovery === undefined && texts.restores(text) ? { ...facts, recovery: { unread: true as const } } : facts
  }
  const vsProfiles = vsProfilesIn(directory, names, ownTexts.keywords ?? [], edition?.id)
  const loaded: LoadedCatalogue = {
    ...ownTexts,
    // The index the catalogue was built from, its texts' facts read from VS Data's records where the snapshot keeps them.
    index: {
      ...index,
      ...(effects
        ? {
            textFacts: {
              get: (key) =>
                remember(readFacts, key, () => (key.startsWith('@') ? heldFactsOf(key.slice(1)) : factsOf(key, effects.get(key)))),
            },
          }
        : {}),
      ...(vsRoster ? { attachments: vsRoster.attachments, attachmentHosts: vsRoster.attachmentHosts } : {}),
    },
  }
  yield
  const vsPoints = vsPointsIn(directory, names, edition?.id)
  return {
    ...loaded,
    ...(vsPoints ? { vsPoints } : {}),
    ...(vsProfiles ? { vsProfiles } : {}),
    // The rules version by VS Data's own IDs, sharing its roster definitions: every rules version the snapshot composes
    // has its release, as one without is not offered (`materializeSummaries`), whether it is the base or not.
    ...(vsRoster?.rulesVersion ? { vs: vsCurrentOf(vsRoster, vsRoster.rulesVersion) } : {}),
    // The current rules read a pick saved in an earlier rules version there, by that version's own release.
    ...(edition ? {} : { vsRosterIn: savedVersionsIn(snapshotDirectory) }),
  }
}

/**
 * A rules version from a snapshot with no BSData tree, read from its VS Data release alone (`treelessCatalogue`): its
 * books, Detachments, roster definitions, points, stat lines and what each rule record does, with the keywords and base
 * sizes its compacted release keeps. Null where the snapshot holds no release for it.
 */
function* treelessCatalogueSteps(
  directory: string,
  revision: Record<string, string>,
  edition: CatalogueEdition | undefined,
  snapshotDirectory: string,
): Steps<LoadedCatalogue | null> {
  const names = frozenNameIn(edition?.id ?? baseRulesVersionIn(snapshotDirectory))
  const vsRoster = vsRosterDefinitionsIn(directory, names, edition?.id)
  if (!vsRoster) return null
  yield
  // What every rule record does, from VS Data's effect blocks where the snapshot keeps them; no catalogue text joins one.
  const effects = vsDataTextFacts(snapshotDirectory, edition?.id, {})
  if (effects) Object.assign(vsRoster, { facts: effects.records(), abilities: effects.abilities() })
  const release = compactReleaseIn(directory, edition?.id)
  const keywords = Object.values(release?.keywords ?? {})
  yield
  const vsPoints = vsPointsIn(directory, names, edition?.id)
  const vsProfiles = vsProfilesIn(directory, names, keywords, edition?.id)
  const policyFile = path.join(directory, 'reference-policy.json')
  const policy = fs.existsSync(policyFile) ? catalogueReferencePolicySchema.parse(JSON.parse(fs.readFileSync(policyFile, 'utf8'))) : null
  yield
  return {
    ...treelessCatalogue(
      {
        ...loadedEditionIn(snapshotDirectory, edition),
        vsRoster,
        keywords,
        ...(vsPoints ? { vsPoints } : {}),
        ...(vsProfiles ? { vsProfiles } : {}),
        ...(release?.units
          ? { baseSizes: baseSizesByEntry({ units: release.units, entries: release.entries }, idsIn(legacyUnitIds, edition?.id ?? null)) }
          : {}),
        ...(edition ? {} : { vsRosterIn: savedVersionsIn(snapshotDirectory) }),
      },
      catalogueRevision({ ...revision, ...(edition ? { edition: edition.id } : {}) }),
    ),
    ...(policy ? { datacardExcludedCatalogueIds: datacardExclusions(policy.datacardExcludedCatalogueIds, edition) } : {}),
  }
}

/** Each rules version's roster definitions and points from the snapshot's releases, read once when first asked for. */
function savedVersionsIn(directory: string) {
  const read = new Map<string, VsRosterData | null>()
  // Named as the current rules version names its entries, which a saved pick is read against.
  const names = frozenNameIn(baseRulesVersionIn(directory))
  return (rulesVersion: string) => remember(read, rulesVersion, () => vsRosterDefinitionsIn(directory, names, rulesVersion))
}

export function catalogueRevision(revisions: Record<string, string>) {
  return hash('sha256', JSON.stringify(Object.entries(revisions).sort(([left], [right]) => left.localeCompare(right))))
}
