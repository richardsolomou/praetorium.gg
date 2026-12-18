import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { RosterPick, VsPick } from '../src/core/roster'
import { savedPickKey } from '../src/core/savedPicks'
import { vsPickIn } from '../src/core/vsPickUpgrade'
import type { rosterFromRow } from '../src/server/rosterPersistence'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { savedPickGate } from './lib/savedPickGate'
import { acceptsOf, settle, shown } from './lib/savedPickMigration'
import { BATTLE_PICKS_RUN, battlePicksRunSchema, rulesVersionOf } from './lib/savedPicksRun'
import { copiedAtOf, savedLists } from './lib/vsDataRosterParity'

/**
 * Freezes the translations of the picks battles fielded, which no save ever rewrites. Over a local production copy
 * (`scripts/fetchProductionCopy.ts`), each catalogue pick of a unit VS Data enrols, in every army a battle fielded, is
 * translated whole and run through the saved lists' per-pick gate (`scripts/migrateSavedPicks.ts`) twice: strictly, and
 * taking the changes `--accept` names. A key enters a set only where every army that holds it kept it there with one
 * meaning, so a key reads the same in every battle. It writes `data-dev/battle-picks.json` and nothing else;
 * `scripts/publishBattlePicks.ts` publishes one of its sets.
 *
 *   pnpm exec tsx scripts/translateBattlePicks.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz [--accept <check or field>]...
 */
const { values, positionals } = parseArgs({
  options: { copy: { type: 'string' }, accept: { type: 'string', multiple: true }, out: { type: 'string' } },
  allowPositionals: true,
})
if (!values.copy) throw new Error('Usage: translateBattlePicks.ts [catalogue directory] --copy <production copy> [--accept <check>]...')
const copy = path.resolve(values.copy)
const started = Date.now()
const { base, editions, enrolled, readOf, translations, withVs } = savedPickGate(path.resolve(positionals[0] ?? 'catalogue-data'))
const modes = { strict: acceptsOf([]), accepted: acceptsOf(values.accept ?? []) }
const kept = { strict: new Map<string, VsPick>(), accepted: new Map<string, VsPick>() }
const refused = { strict: new Set<string>(), accepted: new Set<string>() }
const held = new Set<string>()
const counts = new Map<string, number>()
const count = (label: string, by = 1) => counts.set(label, (counts.get(label) ?? 0) + by)
const meaning = (vs: VsPick) => JSON.stringify(shown(vs))

type List = ReturnType<typeof rosterFromRow>
for (const army of await savedLists(copy)) {
  if (army.kind !== 'battle') continue
  const list = army as unknown as List
  const candidates = list.picks.flatMap((pick: RosterPick, at) => (!pick.vs && enrolled(list.catalogueId, pick) ? [at] : []))
  if (!candidates.length) continue
  count('battle armies with catalogue picks of enrolled units')
  const keys = new Map<number, string>()
  try {
    const loaded = editions.catalogueFor(list.catalogueId)
    const rulesVersion = rulesVersionOf(list.catalogueId, loaded, base)
    const context = { rulesVersion, catalogueId: list.catalogueId, detachmentIds: list.detachmentIds }
    for (const at of candidates) keys.set(at, savedPickKey(context, list.picks[at]!))
    const fresh = translations(list, candidates)
    const current = loaded && vsDefinitionsOf(loaded)
    const found = new Map<number, VsPick>()
    for (const [n, at] of candidates.entries()) {
      const vs = fresh[n]!.vs
      // The army's own rules version must keep the `vs`, else the pick reads as its catalogue choices regardless.
      if (vs && (!current || vsPickIn(current, enrolled(list.catalogueId, list.picks[at]!)!, vs))) found.set(at, vs)
    }
    const before = await readOf(list)
    for (const mode of ['strict', 'accepted'] as const) {
      const { found: settled, dropped } = await settle(before, found, (vs) => readOf(withVs(list, vs)), modes[mode])
      // Why the gate kept a pick on its catalogue choices, by the first change it refused, so a publish can weigh the sets.
      for (const cause of dropped.values()) count(`${mode}: refused by ${cause}`)
      for (const [at, key] of keys) {
        const vs = settled.get(at)
        const prior = kept[mode].get(key)
        if (!vs || (prior && meaning(prior) !== meaning(vs))) refused[mode].add(key)
        else kept[mode].set(key, vs)
      }
    }
  } catch (error) {
    // An army that did not read refuses the keys it holds in both sets, as one that read them otherwise would.
    count(`EXCEPTION: an army did not read (${error instanceof Error ? error.constructor.name : typeof error})`)
    for (const key of keys.values()) for (const mode of ['strict', 'accepted'] as const) refused[mode].add(key)
  }
  for (const key of keys.values()) held.add(key)
}

const publishable = (mode: 'strict' | 'accepted') =>
  Object.fromEntries([...kept[mode]].filter(([key]) => !refused[mode].has(key)).toSorted(([a], [b]) => (a < b ? -1 : 1)))
const run = battlePicksRunSchema.parse({
  copiedAt: await copiedAtOf(copy),
  rulesVersion: base,
  held: [...held].toSorted(),
  accepts: (values.accept ?? []).toSorted(),
  strict: { format: 'praetorium.saved-picks.v1', picks: publishable('strict') },
  accepted: { format: 'praetorium.saved-picks.v1', picks: publishable('accepted') },
})
const out = path.resolve(values.out ?? BATTLE_PICKS_RUN)
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, `${JSON.stringify(run)}\n`, { mode: 0o600 })
count('keys held', run.held.length)
count('keys translated, strict', Object.keys(run.strict.picks).length)
count(`keys translated, accepting ${run.accepts.join(', ') || 'nothing'}`, Object.keys(run.accepted.picks).length)
for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
console.log(`run: ${out}`)
console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
if ([...counts.keys()].some((label) => label.startsWith('EXCEPTION'))) process.exitCode = 1
