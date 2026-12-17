import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { calculateCombat, DEFAULT_COMBAT_OPTIONS } from '../src/core/combat'
import { noExclusions, resolveCombatRequest, strongestWeaponPreferences } from '../src/core/combatMatchup'
import { activeCombatRules } from '../src/core/combatRules'
import { combatAttacks } from '../src/core/combatScenario'
import { combatUnitTarget } from '../src/core/combatUnit'
import { battleSizeSelection } from '../src/core/evaluate'
import type { RosterPick, VsPick } from '../src/core/roster'
import { savedPicksPinSchema, savedPickTranslations, translatesSavedAt, withVsPicks } from '../src/core/savedPicks'
import { vsPickIn } from '../src/core/vsPickUpgrade'
import { type AppDatabase, connect, databaseUrl } from '../src/db/database'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { rosterFromRow } from '../src/server/rosterPersistence'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterDetachments } from '../src/shared/rosterDetachments'
import { rosterLoadoutDatasheets, savedPickRead } from '../src/shared/rosterReads'
import rawPin from '../src/shared/savedPicks.pin.json' with { type: 'json' }
import { vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { u64 } from './lib/productionRosters'
import { backUpRosters, copyRosters, describeFailure, restoreRosters, rewriteBatches, sendRewrites, sourceKey } from './lib/rosterRewrites'
import { acceptsOf, type Migration, migratedPicks, rewriteOf, settle, sheetOf, shown } from './lib/savedPickMigration'
import { ids, translate, vsDefinitionsIn } from './lib/savedPickTranslation'
import { copiedAtOf, savedLists, savedLoadouts } from './lib/vsDataRosterParity'

/**
 * Gives each saved roster's catalogue pick of a unit VS Data enrols its `vs`, where the list then reads the same in points,
 * legality, the simulator and the roster sheet, so it reads as a VS pick before BSData goes. Fielded lists, sealed entries
 * and unit loadouts are only counted. `docs/development/catalogue-data.md` says what it compares, writes and restores.
 *
 *   pnpm exec tsx scripts/migrateSavedPicks.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz [--translations <file>] [--accept <check or field>]...
 *   DATABASE_URL=… pnpm exec tsx scripts/migrateSavedPicks.ts [catalogue directory] --copy … --translations … --send [--limit <n>]
 *   DATABASE_URL=… pnpm exec tsx scripts/migrateSavedPicks.ts --restore data-dev/saved-pick-backup-<time>.ndjson
 */
const { values, positionals } = parseArgs({
  options: {
    copy: { type: 'string' },
    translations: { type: 'string' },
    accept: { type: 'string', multiple: true },
    send: { type: 'boolean' },
    limit: { type: 'string' },
    restore: { type: 'string' },
  },
  allowPositionals: true,
})
// Each run writes its own migration file and backup, so a later run never overwrites the record an earlier send restores from.
const RUN = new Date().toISOString().replaceAll(':', '-')
const MIGRATION = `data-dev/saved-pick-migration-${RUN}.ndjson`
const BACKUP = `data-dev/saved-pick-backup-${RUN}.ndjson`
const STOP = 'data-dev/stop-saved-pick-migration'
const accepts = acceptsOf(values.accept ?? [])
const limit = values.limit === undefined ? undefined : Number(values.limit)
if (limit !== undefined && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a positive whole number')
/** Every choice left open, for the weapon search to settle, as every screen reads it. */
const searched = { preferences: {}, excluded: noExclusions(), allocation: [] }

const stopped = () => (fs.existsSync(STOP) ? `stopped by ${STOP}` : undefined)
/** Runs `use` on `DATABASE_URL`'s database, then closes it. */
async function onDatabase<T>(use: (database: AppDatabase) => Promise<T>) {
  const database = connect(databaseUrl())
  try {
    return await use(database)
  } finally {
    await database.$client.end({ timeout: 5 }).catch(() => {})
  }
}
/**
 * Backs up every row the migrations write, as it is just before, then sends them, stopping before a batch once the stop
 * file exists: an exit code. Nothing is sent unless the backup is written whole.
 */
async function send(migrations: readonly Migration[]) {
  let backedUp: number
  try {
    backedUp = await onDatabase((database) =>
      backUpRosters(
        database,
        migrations.map((row) => row.rosterId),
        BACKUP,
      ),
    )
  } catch (error) {
    console.log(`backup failed: ${describeFailure(error)}; nothing sent`)
    return 1
  }
  console.log(`backup: ${BACKUP}, ${backedUp} rows`)
  return (await sendRewrites(rewriteBatches(migrations.map((row) => rewriteOf(row))), stopped)).failure ? 1 : 0
}

if (values.restore) {
  const file = path.resolve(values.restore)
  process.exitCode = (await onDatabase((database) => restoreRosters(database, file, stopped))).failure ? 1 : 0
} else await migrate()

async function migrate() {
  if (!values.copy) throw new Error('Usage: migrateSavedPicks.ts [catalogue directory] --copy <production copy> [--translations <file>]')
  const copy = path.resolve(values.copy)
  const pin = savedPicksPinSchema.parse(rawPin)
  const bytes = values.translations ? fs.readFileSync(path.resolve(values.translations)) : null
  const pinned = Boolean(bytes && hash('sha256', bytes) === pin.sha256)
  // A send keeps what owners are served, so it takes the pinned translations alone.
  if (values.send && !pinned) throw new Error('Sending takes only the pinned saved-pick translations (--translations)')
  const servedOf = bytes ? savedPickTranslations(JSON.parse(bytes.toString('utf8'))) : null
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
  const unmigrated = (catalogueId: string, picks: readonly RosterPick[]) =>
    picks.filter((pick) => !pick.vs && enrolled(catalogueId, pick)).length

  for (const list of await savedLists(copy))
    if (list.kind !== 'roster')
      count(`not written, ${list.kind}: catalogue picks of enrolled units`, unmigrated(list.catalogueId, list.picks))
  for (const loadout of await savedLoadouts(copy))
    count('not written, loadout: catalogue picks of enrolled units', unmigrated(loadout.catalogueId, loadout.picks))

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

  const { rosters, sealedSources } = await copyRosters(copy)
  const migrations: Migration[] = []
  for (const raw of rosters) {
    try {
      const row = { ...raw, createdAt: u64(raw.createdAt), updatedAt: u64(raw.updatedAt) } as unknown as Parameters<typeof rosterFromRow>[0]
      const list = rosterFromRow(row)
      const loaded = editions.catalogueFor(list.catalogueId)
      const candidates = list.picks.flatMap((pick, at) => (!pick.vs && enrolled(list.catalogueId, pick) ? [at] : []))
      if (!loaded || !candidates.length) continue
      count('catalogue picks of enrolled units', candidates.length)
      if (sealedSources.has(sourceKey(row.userId, row.id))) {
        count('left, sealed source: picks', candidates.length)
        continue
      }
      const nameOf = (at: number) => loaded.index.definitions.get(list.picks[at]!.entryId)?.name ?? list.picks[at]!.entryId
      const served =
        servedOf && translatesSavedAt(pin.copiedAt, row.updatedAt)
          ? withVsPicks(list, catalogueEditionId(list.catalogueId) ?? pin.rulesVersion, servedOf).picks
          : null
      const fresh = translations(list, candidates)
      const current = vsDefinitionsOf(loaded)
      const found = new Map<number, VsPick>()
      for (const [n, at] of candidates.entries()) {
        const vs = served?.[at]?.vs ?? fresh[n]!.vs
        if (served?.[at]?.vs)
          count(`served translation${JSON.stringify(shown(fresh[n]!.vs)) === JSON.stringify(shown(vs)) ? '' : ', fresh one differs'}`)
        // The list's own rules version must keep the `vs`, else the pick reads as its catalogue choices regardless.
        const left = !vs
          ? `${fresh[n]!.outcome}: ${fresh[n]!.reason}`
          : current && !vsPickIn(current, enrolled(list.catalogueId, list.picks[at]!)!, vs) && 'not read in the list'
        if (!left) found.set(at, vs!)
        else {
          gap(nameOf(at), left)
          count(`left, ${vs ? left : fresh[n]!.outcome}: picks`)
        }
      }
      const withVs = (vs: ReadonlyMap<number, VsPick>) => ({
        ...list,
        picks: list.picks.map((pick, at) => (vs.has(at) ? { ...pick, vs: vs.get(at)! } : pick)),
      })
      const before = await readOf(list)
      const { found: kept, after, dropped, accepted, examples: firsts } = await settle(before, found, (vs) => readOf(withVs(vs)), accepts)
      for (const [cause, { at, ...example }] of firsts) if (!examples.has(cause)) examples.set(cause, { name: nameOf(at), ...example })
      for (const [at, cause] of dropped) {
        gap(nameOf(at), `changes ${cause}`)
        count(`left, changes ${cause.replace(/ \(.*/, '')}: picks`)
      }
      if (!kept.size) continue
      // An accepted change can move a pick left on its catalogue choices too, as a migrated leader's rules reach its unit.
      for (const [at, causes] of accepted)
        for (const cause of causes) count(`${kept.has(at) ? 'migrated' : 'kept'} with an accepted change, ${cause}: picks`)
      count('migrated: picks', kept.size)
      count(
        'migrated whose ability words change: picks',
        [...kept.keys()].filter((at) => after.picks[at]!.words !== before.picks[at]!.words).length,
      )
      count('migrated: rosters')
      const migrated = migratedPicks(row.picks, kept)
      const reread = rosterFromRow({ ...row, picks: migrated })
      if (JSON.stringify(reread.picks) !== JSON.stringify(withVs(kept).picks)) count('MISMATCH: a migrated row reads otherwise')
      const { id: rosterId, userId, catalogueId, detachmentId, borrowedDetachmentId } = row
      migrations.push({
        ...{ rosterId, userId, catalogueId, detachmentId: detachmentId ?? null, borrowedDetachmentId: borrowedDetachmentId ?? null },
        updatedAt: row.updatedAt,
        stored: row.picks,
        migrated,
      })
    } catch (error) {
      count(`EXCEPTION: a roster did not read (${error instanceof Error ? error.constructor.name : typeof error})`)
    }
  }

  fs.mkdirSync('data-dev', { recursive: true })
  fs.writeFileSync(MIGRATION, migrations.map((row) => `${JSON.stringify(row)}\n`).join(''), { mode: 0o600, flag: 'wx' })
  console.log(`migration file: ${MIGRATION}`)
  const byCount = [...gaps].toSorted(([a, m], [b, n]) => n - m || a.localeCompare(b))
  const report = { gaps: Object.fromEntries(byCount), examples: Object.fromEntries(examples) }
  fs.writeFileSync('data-dev/saved-pick-migration-gaps.json', `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
  console.log(`translations: ${pinned ? 'pinned' : bytes ? 'not the pinned file' : 'none, fresh only'}`)
  console.log(`copy taken ${copiedAt <= pin.copiedAt ? 'before' : 'after'} the pinned translations' copy`)
  console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
  const failures = [...counts.keys()].filter((label) => /^(MISMATCH|EXCEPTION)/.test(label))
  if (failures.length) {
    console.log(`gate failed: ${failures.join(', ')}${values.send ? '; nothing sent' : ''}`)
    process.exitCode = 1
  } else if (values.send) process.exitCode = await send(migrations.slice(0, limit))
}
