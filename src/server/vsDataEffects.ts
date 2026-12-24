import fs from 'node:fs'
import path from 'node:path'
import { remember } from '../core/collections'
import type { TextFacts } from '../core/textFacts'
import type { VsRosterData } from '../shared/vsDataLegality'
import { textFactsOfVsData, vsDataEffectsPath, type VsDataEffectsFile } from '../shared/vsDataEffects'
import { bsdataRecordsIn, successorAbilitiesIn } from './bsdataRecords'
import { readCatalogueComposition } from './catalogueComposition'
import { shareRecords } from './sharedJson'
import { readVsDataRelease } from './vsDataSummaries'

/**
 * A rules version's rule records as a VS pick reads them, by record key alone (`VsRosterData.facts`, `abilities`): what
 * each record VS Data has read does, and the ability records the frozen maps and VS Data's aliases file each saved ID as.
 * Null where the snapshot keeps no effect blocks for the rules version.
 */
export function vsRuleRecordsIn(
  /** The snapshot, which holds every rules version's release. */
  root: string,
  edition?: string,
): Required<Pick<VsRosterData, 'facts' | 'abilities'>> | null {
  const entry = readCatalogueComposition(root)?.editions.find((candidate) => (edition ? candidate.edition.id === edition : candidate.base))
  const file = entry && path.join(root, 'summaries', `${entry.summaries ?? entry.edition.id}.json`)
  const release = entry && readVsDataRelease(root, entry.edition.id)
  if (!file || !release || !fs.existsSync(vsDataEffectsPath(file))) return null
  const effects = shareRecords((JSON.parse(fs.readFileSync(vsDataEffectsPath(file), 'utf8')) as VsDataEffectsFile).effects)
  // The record each BSData rule, profile or entry is, by VS Data's alias of it or the frozen map, on the datasheet it is one.
  const records = bsdataRecordsIn(release, entry.base ? null : entry.edition.id)
  const facts = new Map<string, TextFacts>()
  const factsOf = (record: string) => remember(facts, record, () => textFactsOfVsData(named(record, effects[record]!)))
  const ability = (key: string | null) => key === null || key.startsWith('ability:')
  const only = <T extends string | null>(map: Readonly<Record<string, T>>, kept: (key: T) => boolean) =>
    Object.fromEntries(Object.entries(map).filter(([, key]) => kept(key)))
  // A datasheet's profile filed as a core keyword rule, as a Damaged bracket, stays, since it stands for the unit's own record of it.
  const bySheet = only(records.bySheet, (key) => ability(key) || Boolean(key?.startsWith('core-ability:')))
  const names = release.names?.abilities ?? {}
  // A shared rule no unit owns (`shared.<rule>`, as Strategic Commander), each unit it is given to by VS Data id; a
  // `shared.<unit>.<rule>` record is one unit's card rule its copies in other books print alike, as the catalogue does.
  const unitRules: Record<string, string[]> = {}
  for (const [unit, { shared }] of Object.entries(release.units))
    for (const id of shared ?? []) if (id.split('.').length === 2 && names[id]) (unitRules[unit] ??= []).push(id)
  return {
    facts: Object.fromEntries(Object.keys(effects).map((record) => [record, factsOf(record)])),
    abilities: {
      records: { byId: only(records.byId, ability), bySheet },
      names,
      successors: successorAbilitiesIn(release),
      unitRules,
      ...(release.offers ? { offers: release.offers } : {}),
      shared: Object.fromEntries(
        Object.entries(release.units).flatMap(([unit, held]) => (held.shared?.length ? [[unit, held.shared]] : [])),
      ),
    },
  }
}

const CORE = 'core-ability:'
const referenceNames = (blocks: Record<string, unknown> | undefined) =>
  Array.isArray(blocks?.references) ? (blocks.references as string[]) : []
const ruleId = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** A core keyword rule's record names that rule, as the text it joins is the rule, so its datasheet lists it. */
function named(record: string, blocks: VsDataEffectsFile['effects'][string]) {
  if (!record.startsWith(CORE)) return blocks
  const name = record.slice(CORE.length).replaceAll('-', ' ')
  const references = referenceNames(blocks)
  return references.some((reference) => ruleId(reference) === record.slice(CORE.length))
    ? blocks
    : { ...blocks, references: [...references, name.replace(/^./, (first) => first.toUpperCase())] }
}
