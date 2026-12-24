import fs from 'node:fs'
import path from 'node:path'
import type { TextFacts } from '../core/textFacts'
import type { VsRosterData } from '../shared/vsDataLegality'
import { completeSteps, type Steps } from '../shared/steps'
import { textFactsOfVsData, vsDataEffectsPath, type VsDataEffectsFile } from '../shared/vsDataEffects'
import { bsdataRecordsIn, successorAbilitiesIn } from './bsdataRecords'
import { readCatalogueComposition } from './catalogueComposition'
import { shareRecordsSteps } from './sharedJson'
import { readVsDataRelease } from './vsDataSummaries'

/**
 * A rules version's rule records as a VS pick reads them, by record key alone (`VsRosterData.facts`, `abilities`): what
 * each record VS Data has read does, and the ability records the frozen maps and VS Data's aliases file each saved ID as.
 * Null where the snapshot keeps no effect blocks for the rules version.
 */
export const vsRuleRecordsIn = (...args: Parameters<typeof vsRuleRecordsSteps>) => completeSteps(vsRuleRecordsSteps(...args))

/** `vsRuleRecordsIn`, pausing between the files it reads and every few records. */
export function* vsRuleRecordsSteps(
  /** The snapshot, which holds every rules version's release. */
  root: string,
  edition?: string,
): Steps<Required<Pick<VsRosterData, 'facts' | 'abilities'>> | null> {
  const entry = readCatalogueComposition(root)?.editions.find((candidate) => (edition ? candidate.edition.id === edition : candidate.base))
  const file = entry && path.join(root, 'summaries', `${entry.summaries ?? entry.edition.id}.json`)
  const release = entry && readVsDataRelease(root, entry.edition.id)
  yield
  if (!file || !release || !fs.existsSync(vsDataEffectsPath(file))) return null
  const text = fs.readFileSync(vsDataEffectsPath(file), 'utf8')
  yield
  const read = (JSON.parse(text) as VsDataEffectsFile).effects
  yield
  const effects = yield* shareRecordsSteps(read)
  yield
  // The record each BSData rule, profile or entry is, by VS Data's alias of it or the frozen map, on the datasheet it is one.
  const records = bsdataRecordsIn(release, entry.base ? null : entry.edition.id)
  yield
  const facts: Record<string, TextFacts> = {}
  let left = RECORDS_PER_STEP
  for (const [record, blocks] of Object.entries(effects)) {
    if (!left--) {
      left = RECORDS_PER_STEP
      yield
    }
    facts[record] = textFactsOfVsData(named(record, blocks))
  }
  yield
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
    facts,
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

/** How many records are read between two steps: a few milliseconds' work. */
const RECORDS_PER_STEP = 50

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
