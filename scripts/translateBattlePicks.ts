import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { RosterPick, VsPick } from '../src/core/roster'
import type { BattlePicks } from '../src/core/savedPicks'
import { vsPickIn } from '../src/core/vsPickUpgrade'
import type { rosterFromRow } from '../src/server/rosterPersistence'
import { armyReadDigest } from '../src/server/savedPicks'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { savedPickGate } from './lib/savedPickGate'
import { acceptsOf, settle } from './lib/savedPickMigration'
import { BATTLE_PICKS_RUN, battlePicksRunSchema, rulesVersionOf } from './lib/savedPicksRun'
import { copiedAtOf, savedLists } from './lib/vsDataRosterParity'

/**
 * Freezes the translations of the armies battles fielded, which no save ever rewrites. Over a local production copy
 * (`scripts/fetchProductionCopy.ts`), each catalogue pick of a unit VS Data enrols, in every army a battle fielded, is
 * translated whole and run through the saved lists' per-pick gate (`scripts/migrateSavedPicks.ts`) twice: strictly, and
 * taking the changes `--accept` names. Each army keeps what the gate kept of its own picks, by its battle and place in
 * the log, so no army's translation rests on another's. It writes `data-dev/battle-picks.json` and nothing else;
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
const armies: Record<'strict' | 'accepted', BattlePicks['armies']> = { strict: {}, accepted: {} }
const counts = new Map<string, number>()
const count = (label: string, by = 1) => counts.set(label, (counts.get(label) ?? 0) + by)

type List = ReturnType<typeof rosterFromRow>
for (const army of await savedLists(copy)) {
  if (army.kind !== 'battle') continue
  const list = army as unknown as List
  const candidates = list.picks.flatMap((pick: RosterPick, at) => (!pick.vs && enrolled(list.catalogueId, pick) ? [at] : []))
  if (!candidates.length) continue
  count('battle armies with catalogue picks of enrolled units')
  count('catalogue picks of enrolled units', candidates.length)
  try {
    const loaded = editions.catalogueFor(list.catalogueId)
    // An army whose catalogue loads as another rules version stops here, as it would read another army's units.
    rulesVersionOf(list.catalogueId, loaded, base)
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
      if (!settled.size) continue
      armies[mode][army.id] = { of: armyReadDigest(list), picks: Object.fromEntries([...settled].map(([at, vs]) => [String(at), vs])) }
      count(`${mode}: armies translated`)
      count(`${mode}: picks translated`, settled.size)
    }
  } catch (error) {
    // An army that did not read takes no translation in either set.
    count(`EXCEPTION: an army did not read (${error instanceof Error ? error.constructor.name : typeof error})`)
  }
}

const sorted = (mode: 'strict' | 'accepted') => Object.fromEntries(Object.entries(armies[mode]).toSorted(([a], [b]) => (a < b ? -1 : 1)))
const run = battlePicksRunSchema.parse({
  copiedAt: await copiedAtOf(copy),
  rulesVersion: base,
  accepts: (values.accept ?? []).toSorted(),
  strict: { format: 'praetorium.battle-picks.v1', armies: sorted('strict') },
  accepted: { format: 'praetorium.battle-picks.v1', armies: sorted('accepted') },
})
const out = path.resolve(values.out ?? BATTLE_PICKS_RUN)
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, `${JSON.stringify(run)}\n`, { mode: 0o600 })
console.log(`accepted: ${run.accepts.join(', ') || 'nothing'}`)
for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
console.log(`run: ${out}`)
console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
if ([...counts.keys()].some((label) => label.startsWith('EXCEPTION'))) process.exitCode = 1
