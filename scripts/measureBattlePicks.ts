import fs from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { createGunzip } from 'node:zlib'
import { calculateCombat, DEFAULT_COMBAT_OPTIONS } from '../src/core/combat'
import { noExclusions, resolveCombatRequest, strongestWeaponPreferences } from '../src/core/combatMatchup'
import { activeCombatRules } from '../src/core/combatRules'
import { combatAttacks } from '../src/core/combatScenario'
import { combatUnitTarget } from '../src/core/combatUnit'
import { battleSizeSelection } from '../src/core/evaluate'
import type { RosterPick, VsPick } from '../src/core/roster'
import { vsPickIn } from '../src/core/vsPickUpgrade'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import type { rosterFromRow } from '../src/server/rosterPersistence'
import { rosterDetachments } from '../src/shared/rosterDetachments'
import { rosterLoadoutDatasheets, savedPickRead } from '../src/shared/rosterReads'
import { vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { acceptsOf, settle, sheetOf, shown } from './lib/savedPickMigration'
import { ids, translate, vsDefinitionsIn } from './lib/savedPickTranslation'
import { copiedAtOf, savedLists, savedLoadouts } from './lib/vsDataRosterParity'

/**
 * Scratch, F2-7c's Q1 measure: never merged. Over a local production copy (`scripts/fetchProductionCopy.ts`, with the
 * `battle_combat_freezes` keys), counts (b) catalogue picks of units VS Data does not enrol, in every saved roster, battle
 * army, sealed entry and loadout, and (a) catalogue picks in battle armies with no combat freeze, which it runs through
 * M3's per-pick gate (`scripts/migrateSavedPicks.ts`) in dry mode: how many it would translate, how many it refuses, and why.
 * It writes nothing but its report, which names units and no list or player.
 *
 *   pnpm exec tsx scripts/measureBattlePicks.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz [--accept <check or field>]...
 */
const { values, positionals } = parseArgs({
  options: { copy: { type: 'string' }, accept: { type: 'string', multiple: true }, report: { type: 'string' } },
  allowPositionals: true,
})
const accepts = acceptsOf(values.accept ?? [])
/** Every choice left open, for the weapon search to settle, as every screen reads it. */
const searched = { preferences: {}, excluded: noExclusions(), allocation: [] }

/** Each fielding command's key, `battleId/seq`, by how its combat is frozen: inline, stored beside it, pending, refused or none. */
async function freezesOf(file: string) {
  const inline = new Set<string>()
  const beside = new Map<string, string>()
  let freezeRows = 0
  const lines = createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })
  for await (const line of lines) {
    if (!line) continue
    const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    for (const row of entry.rows ?? []) {
      if (entry.product === 'commands') {
        const body = JSON.parse(row.body as string) as { kind?: string; roster?: { frozenCombat?: unknown } }
        if (body.kind === 'attach-roster' && body.roster?.frozenCombat) inline.add(`${row.battleId as string}/${row.seq as number}`)
      }
      if (entry.product === 'combatFreezes') {
        freezeRows++
        beside.set(`${row.battleId as string}/${row.rosterSeq as number}`, row.status as string)
      }
    }
  }
  if (!freezeRows) throw new Error('The copy holds no battle_combat_freezes rows: fetch it with the combatFreezes table')
  return (key: string) => (inline.has(key) ? 'inline' : (beside.get(key) ?? 'none'))
}

await measure()

async function measure() {
  if (!values.copy) throw new Error('Usage: measureBattlePicks.ts [catalogue directory] --copy <production copy>')
  const copy = path.resolve(values.copy)
  const started = Date.now()
  const directory = path.resolve(positionals[0] ?? 'catalogue-data')
  const copiedAt = await copiedAtOf(copy)
  const { catalogue, rules } = loadSnapshot(directory)
  const base = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)?.edition.id
  if (!base) throw new Error(`${directory} has no base rules version`)
  const definitionsOf = vsDefinitionsIn(directory)
  const editions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
  )
  const counts = new Map<string, number>()
  const count = (label: string, by = 1) => by && counts.set(label, (counts.get(label) ?? 0) + by)
  const gaps = new Map<string, number>()
  const gap = (name: string, cause: string) => gaps.set(`${name}: ${cause}`, (gaps.get(`${name}: ${cause}`) ?? 0) + 1)
  const examples = new Map<string, unknown>()
  const enrolled = (catalogueId: string, pick: RosterPick) => {
    const loaded = editions.catalogueFor(catalogueId)
    return loaded ? vsUnitIdOf(loaded, pick.catalogueId ?? catalogueId, pick.entryId) : undefined
  }

  // The defenders every pick attacks, each with its keywords, which an attacker's rule can ask of it.
  const marines = catalogue.factions.find((faction) => faction.name === 'Imperium - Adeptus Astartes - Space Marines')!.id
  const defenders = ['Intercessor Squad', 'Land Raider'].map((name) => {
    const entryId = unitIdsIn(catalogue, marines).find((id) => catalogue.index.definitions.get(id)?.name === name)!
    const unit = rosterCombatant(catalogue, rules, { catalogueId: marines, detachmentIds: [], picks: [{ entryId }], pickIndex: 0 })!
    const fielded = { sheet: unit.selected, carriers: unit.carriers, models: unit.models }
    const defender = { ...fielded, rules: activeCombatRules(unit.rules, {}) }
    return { name, target: combatUnitTarget(fielded).target!, keywords: unit.selected.keywords, defender }
  })
  type List = ReturnType<typeof rosterFromRow>
  /** What the simulator fields of a pick in its list. */
  const simulatorOf = async (list: List, pickIndex: number) => {
    const unit = rosterCombatant(editions.catalogueFor(list.catalogueId)!, editions.rulesFor(list.catalogueId), { ...list, pickIndex })
    if (!unit) return null
    const fielded = { sheet: unit.selected, carriers: unit.carriers, models: unit.models }
    const attacker = { ...fielded, rules: activeCombatRules(unit.rules, {}) }
    const damage: Record<string, string> = {}
    for (const { name, target, keywords, defender } of defenders) {
      const preferences = await strongestWeaponPreferences(attacker, defender, searched, {}, async (requests) =>
        requests.map((request) => resolveCombatRequest(request)),
      )
      const attacks = combatAttacks(attacker, { keywords, rules: [] }, preferences, noExclusions())
      for (const phase of ['ranged', 'melee'] as const) {
        const attack = attacks[phase].base
        const options = { ...DEFAULT_COMBAT_OPTIONS, phase }
        damage[`${phase} against ${name}`] = attack ? calculateCombat({ ...attack, target, options }).meanDamage.toFixed(3) : 'none'
      }
    }
    return shown({ target: combatUnitTarget(fielded).target, rules: unit.rules.map((rule) => rule.name), damage })
  }
  /** Everything a player sees of a list that a pick's `vs` could move. */
  const readOf = async (list: List) => {
    const loaded = editions.catalogueFor(list.catalogueId)!
    const listRules = editions.rulesFor(list.catalogueId)
    const price = calculateRosterPrice(savedRosterPriceInput(list), loaded, listRules)
    const picks = []
    for (const index of list.picks.keys()) {
      const unit = price?.units.find((priced) => priced.key === index)
      const { size, toggles, enhancements, upgrades } = unit ?? {}
      picks.push({
        points: unit?.points ?? null,
        // A toggle's key is its entry's ID, which a VS pick spells in VS Data's: its name and state are what a player sees.
        legality: shown({
          models: size?.models,
          toggles: toggles?.flatMap((toggle) => (toggle.selected ? [toggle.name] : [])),
          enhancements,
          upgrades,
        }),
        simulator: await simulatorOf(list, index),
        ...sheetOf(rosterLoadoutDatasheets(loaded, savedPickRead(list, index)!, listRules).selected),
      })
    }
    const { points, errors, attachmentErrors, detachmentError, borrowedError, unhandled, builtAsSaved } = price ?? {}
    return {
      list: JSON.stringify(shown({ points, errors, attachmentErrors, detachmentError, borrowedError, unhandled, builtAsSaved })),
      picks,
    }
  }
  /** Each pick translated whole as `scripts/translateSavedPicks.ts` translates it, in its list. */
  const translations = (list: List, at: readonly number[]) => {
    const loaded = editions.catalogueFor(list.catalogueId)!
    const edition = loaded.edition?.id ?? base
    const definitions = definitionsOf(edition)
    const price = calculateRosterPrice(
      { ...savedRosterPriceInput(list), includeUnitLimits: false },
      loaded,
      editions.rulesFor(list.catalogueId),
    )
    const retained = list.catalogueId.includes('~')
    const key = (keys: Record<string, string>, id: string) => (retained ? keys[`${edition}~${id}`] : undefined) ?? keys[id]
    const roster = [
      ...[battleSizeSelection(loaded.index, list.limit)].flatMap((selection) => (selection ? [selection] : [])),
      ...rosterDetachments(loaded, list.catalogueId, list.detachmentIds).selections,
    ]
    return at.map((index) => {
      const priced = price?.units.find((entry) => entry.key === index)
      if (!definitions || !priced) return { outcome: 'unmatched', reason: 'not priced', vs: undefined }
      return translate({
        base: { edition: base, index: catalogue.index },
        definitions,
        loaded,
        catalogueId: list.catalogueId,
        edition,
        roster,
        faction: key(ids.books, list.catalogueId.slice(list.catalogueId.indexOf('~') + 1)) ?? '',
        detachments: list.detachmentIds.flatMap((id) => key(ids.detachments, id) ?? []),
        battleSize: definitions.all('battle-size').find((size) => size.data.points === list.limit)?.id,
        pick: list.picks[index]!,
        priced,
        loadout: false,
      })
    })
  }

  const freezeOf = await freezesOf(copy)
  const lists = await savedLists(copy)
  // (b): catalogue picks of units VS Data does not enrol, by where they stand, and by unit.
  const unenrolled = new Map<string, number>()
  const census = (kind: string, catalogueId: string, picks: readonly RosterPick[], frozen?: string) => {
    for (const pick of picks) {
      if (pick.vs) {
        count(`all, ${kind}: VS picks`)
        continue
      }
      count(`all, ${kind}: catalogue picks`)
      if (enrolled(catalogueId, pick)) continue
      count(`(b) ${kind}${frozen ? `, freeze ${frozen}` : ''}: catalogue picks of units VS Data does not enrol`)
      const loaded = editions.catalogueFor(catalogueId)
      const name = loaded?.index.definitions.get(pick.entryId)?.name ?? (loaded ? 'no such entry' : 'no such book')
      unenrolled.set(`${kind}: ${name}`, (unenrolled.get(`${kind}: ${name}`) ?? 0) + 1)
    }
  }
  for (const list of lists) census(list.kind, list.catalogueId, list.picks, list.kind === 'battle' ? freezeOf(list.id) : undefined)
  for (const loadout of await savedLoadouts(copy)) census('loadout', loadout.catalogueId, loadout.picks)

  // (a): battle armies with no stored freeze, through M3's gate.
  for (const list of lists) {
    if (list.kind !== 'battle') continue
    const frozen = freezeOf(list.id)
    count(`battle armies, freeze ${frozen}`)
    if (frozen === 'inline' || frozen === 'stored') continue
    try {
      const loaded = editions.catalogueFor(list.catalogueId)
      if (!loaded) {
        count('(a) EXCEPTION: no served catalogue for the army')
        continue
      }
      const catalogued = list.picks.filter((pick) => !pick.vs).length
      count('(a) battle armies without a freeze')
      if (catalogued) count('(a) battle armies without a freeze, with catalogue picks')
      count('(a) catalogue picks', catalogued)
      const candidates = list.picks.flatMap((pick, at) => (!pick.vs && enrolled(list.catalogueId, pick) ? [at] : []))
      count('(a) catalogue picks of enrolled units (gate candidates)', candidates.length)
      if (!candidates.length) continue
      const nameOf = (at: number) => loaded.index.definitions.get(list.picks[at]!.entryId)?.name ?? list.picks[at]!.entryId
      const fresh = translations(list as unknown as List, candidates)
      const current = vsDefinitionsOf(loaded)
      const found = new Map<number, VsPick>()
      for (const [n, at] of candidates.entries()) {
        const vs = fresh[n]!.vs
        const left = !vs
          ? `${fresh[n]!.outcome}: ${fresh[n]!.reason}`
          : current && !vsPickIn(current, enrolled(list.catalogueId, list.picks[at]!)!, vs) && 'not read in the list'
        if (!left) found.set(at, vs!)
        else {
          gap(nameOf(at), left)
          count(`(a) refused, ${vs ? left : fresh[n]!.outcome}: picks`)
        }
      }
      const withVs = (vs: ReadonlyMap<number, VsPick>) => ({
        ...list,
        picks: list.picks.map((pick, at) => (vs.has(at) ? { ...pick, vs: vs.get(at)! } : pick)),
      })
      const before = await readOf(list as unknown as List)
      const {
        found: kept,
        dropped,
        accepted,
        examples: firsts,
      } = await settle(before, found, (vs) => readOf(withVs(vs) as unknown as List), accepts)
      for (const [cause, { at, ...example }] of firsts) if (!examples.has(cause)) examples.set(cause, { name: nameOf(at), ...example })
      for (const [at, cause] of dropped) {
        gap(nameOf(at), `changes ${cause}`)
        count(`(a) refused, changes ${cause.replace(/ \(.*/, '')}: picks`)
      }
      for (const [at, causes] of accepted)
        for (const cause of causes) count(`(a) ${kept.has(at) ? 'translated' : 'kept'} with an accepted change, ${cause}: picks`)
      count('(a) translated: picks', kept.size)
      if (kept.size) count('(a) battle armies with a translated pick')
    } catch (error) {
      count(`(a) EXCEPTION: an army did not read (${error instanceof Error ? error.constructor.name : typeof error})`)
    }
  }

  const report = {
    refusedByUnit: Object.fromEntries([...gaps].toSorted(([a, m], [b, n]) => n - m || a.localeCompare(b))),
    unenrolledByUnit: Object.fromEntries([...unenrolled].toSorted(([a, m], [b, n]) => n - m || a.localeCompare(b))),
    examples: Object.fromEntries(examples),
  }
  const out = path.resolve(values.report ?? '/tmp/f27q1-report.json')
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
  console.log(`accepted: ${(values.accept ?? []).join(', ') || 'nothing'}`)
  console.log(`copy taken: ${copiedAt}`)
  console.log(`report: ${out}`)
  console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
}
