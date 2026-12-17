import { createHash, hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { battleSizeSelection } from '../src/core/evaluate'
import type { RosterPick, VsPick } from '../src/core/roster'
import { ROSTER_CONVERSIONS_MAX, rosterIdRewritesSchema } from '../src/core/rosterConversions'
import { detachmentIds } from '../src/core/savedRoster'
import { savedPicksPinSchema, savedPickTranslations, translatesSavedAt, withVsPicks } from '../src/core/savedPicks'
import { vsPickIn } from '../src/core/vsPickUpgrade'
import { connect, databaseUrl } from '../src/db/database'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { callProduct } from '../src/server/product/dispatch'
import { rosterFromRow } from '../src/server/rosterPersistence'
import rawPin from '../src/shared/savedPicks.pin.json' with { type: 'json' }
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { rosterDetachments } from '../src/shared/rosterDetachments'
import { datasheetCombatant } from '../src/shared/rosterCombatRules'
import { rosterLoadoutDatasheets, savedPickRead } from '../src/shared/rosterReads'
import { vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { u64 } from './lib/productionRosters'
import { ids, translate, vsDefinitionsIn } from './lib/savedPickTranslation'
import { copiedAtOf, savedLists, savedLoadouts } from './lib/vsDataRosterParity'

/**
 * Gives every saved roster's catalogue pick of a unit VS Data enrols (a pick with no `vs` whose datasheet `vsUnitIdOf`
 * reads as a VS Data unit) its `vs`, so it reads as a VS pick before BSData goes. The `vs` is the translation its owner is
 * served (`--translations`, the pinned file, for a roster saved before the pin's copy), else a fresh `translate`. A pick
 * takes it only where the list then reads the same in every way a player sees: the list's points and errors, each unit's
 * points and errors, and every pick's simulator read (`datasheetCombatant`) and roster sheet (`rosterLoadoutDatasheets`).
 * A pick that changes any of them stays a catalogue pick, counted by cause.
 *
 * Lists fielded into a battle are frozen in their battle's log, and sealed entries in their event, so neither is written:
 * the run only counts what they hold. A roster an unrevealed sealed entry was submitted from is skipped, as
 * `rewrite_roster_ids` skips it again when sending.
 *
 * `--copy` reads a local production copy (`scripts/fetchProductionCopy.ts`) and prints counts only. It writes
 * `data-dev/saved-pick-migration.ndjson` (each roster it would write: its stored and its migrated picks, which name lists,
 * so it stays in `data-dev`) and `data-dev/saved-pick-migration-gaps.json` (the picks left as catalogue picks, counted by
 * datasheet and cause, naming no list). `--send` writes them through `rewrite_roster_ids`, 20 lists a transaction, only
 * while each row still stores what the copy read, and keeps each row's version. `--limit <n>` sends the first `n` lists
 * alone, and the run stops before the next batch once `data-dev/stop-saved-pick-migration` exists. `--restore <file>` puts
 * back the stored picks of a migration file, for rows unchanged since.
 *
 *   pnpm exec tsx scripts/migrateSavedPicks.ts [catalogue directory] --copy data-dev/production-lists.ndjson.gz [--translations <file>]
 *   DATABASE_URL=… pnpm exec tsx scripts/migrateSavedPicks.ts [catalogue directory] --copy … --translations … --send [--limit <n>]
 *   DATABASE_URL=… pnpm exec tsx scripts/migrateSavedPicks.ts --restore data-dev/saved-pick-migration.ndjson
 */
const { values, positionals } = parseArgs({
  options: {
    copy: { type: 'string' },
    translations: { type: 'string' },
    send: { type: 'boolean' },
    limit: { type: 'string' },
    restore: { type: 'string' },
  },
  allowPositionals: true,
})
const MIGRATION = 'data-dev/saved-pick-migration.ndjson'
const STOP = 'data-dev/stop-saved-pick-migration'
type Rewrites = z.input<typeof rosterIdRewritesSchema>
const migrationSchema = z.object({
  rosterId: z.string(),
  userId: z.string(),
  updatedAt: z.number(),
  catalogueId: z.string(),
  detachmentId: z.string().nullable(),
  borrowedDetachmentId: z.string().nullable(),
  stored: z.string(),
  migrated: z.string(),
})
type Migration = z.infer<typeof migrationSchema>
/** A migration as the rewrite that makes it, or, from `migrated`, the one that puts it back. */
const rewriteOf = (row: Migration, from: 'stored' | 'migrated'): Rewrites[number] => ({
  rosterId: row.rosterId,
  userId: row.userId,
  updatedAt: row.updatedAt,
  read: { catalogueId: row.catalogueId, detachmentId: row.detachmentId, borrowedDetachmentId: row.borrowedDetachmentId, picks: row[from] },
  catalogueId: row.catalogueId,
  detachmentIds: detachmentIds(row.detachmentId),
  borrowedDetachmentId: row.borrowedDetachmentId,
  picks: row[from === 'stored' ? 'migrated' : 'stored'],
})

if (values.restore) {
  const rows = fs
    .readFileSync(path.resolve(values.restore), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => migrationSchema.parse(JSON.parse(line)))
  process.exitCode = await send(rows.map((row) => rewriteOf(row, 'migrated')))
} else await migrate()

async function migrate() {
  if (!values.copy)
    throw new Error('Usage: migrateSavedPicks.ts [catalogue directory] --copy <production copy> [--translations <file>] [--send]')
  const pin = savedPicksPinSchema.parse(rawPin)
  const bytes = values.translations ? fs.readFileSync(path.resolve(values.translations)) : null
  const pinned = Boolean(bytes && hash('sha256', bytes) === pin.sha256)
  // A send keeps what owners are served, so it takes the pinned translations alone.
  if (values.send && !pinned) throw new Error('Sending takes only the pinned saved-pick translations (--translations)')
  const servedOf = bytes ? savedPickTranslations(JSON.parse(bytes.toString('utf8'))) : null
  const started = Date.now()
  const directory = path.resolve(positionals[0] ?? 'catalogue-data')
  const copiedAt = await copiedAtOf(path.resolve(values.copy))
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
  const enrolled = (catalogueId: string, pick: RosterPick) => {
    const loaded = editions.catalogueFor(catalogueId)
    return loaded ? vsUnitIdOf(loaded, pick.catalogueId ?? catalogueId, pick.entryId) : undefined
  }

  // Fielded lists, sealed entries and loadouts are not written: what they hold is counted for the steps that need them.
  for (const list of await savedLists(path.resolve(values.copy)))
    if (list.kind !== 'roster')
      count(
        `not written, ${list.kind}: catalogue picks of enrolled units`,
        list.picks.filter((pick) => !pick.vs && enrolled(list.catalogueId, pick)).length,
      )
  for (const loadout of await savedLoadouts(path.resolve(values.copy)))
    count(
      'not written, loadout: catalogue picks of enrolled units',
      loadout.picks.filter((pick) => !pick.vs && enrolled(loadout.catalogueId, pick)).length,
    )

  const { rosters, sealedSources } = await rostersOf(path.resolve(values.copy))
  type List = ReturnType<typeof rosterFromRow>
  const digest = (value: unknown) =>
    createHash('sha256')
      .update(JSON.stringify(value ?? null))
      .digest('hex')
  /** Everything a player sees of a list that a pick's `vs` could move. */
  const readOf = (list: List) => {
    const loaded = editions.catalogueFor(list.catalogueId)!
    const listRules = editions.rulesFor(list.catalogueId)
    const price = calculateRosterPrice(savedRosterPriceInput(list), loaded, listRules)
    const unit = (index: number) => price?.units.find((priced) => priced.key === index)
    return {
      list: digest(price && { points: price.points, errors: price.errors }),
      picks: list.picks.map((_, index) => {
        const read = savedPickRead(list, index)!
        return {
          points: digest(unit(index)?.points),
          legality: digest(unit(index)?.errors),
          simulator: digest(datasheetCombatant(loaded, listRules, { ...list, pickIndex: index })),
          sheet: digest(rosterLoadoutDatasheets(loaded, read, listRules).selected),
        }
      }),
    }
  }

  const migrations: Migration[] = []
  for (const row of rosters) {
    try {
      count('rosters')
      const list = rosterFromRow(row)
      const loaded = editions.catalogueFor(list.catalogueId)
      const candidates = list.picks.flatMap((pick, at) => (!pick.vs && enrolled(list.catalogueId, pick) ? [at] : []))
      if (!candidates.length) continue
      count('rosters with catalogue picks of enrolled units')
      count('catalogue picks of enrolled units', candidates.length)
      if (sealedSources.has(JSON.stringify([row.userId, row.id]))) {
        count('skipped, sealed source: picks', candidates.length)
        continue
      }
      const definitions = loaded && definitionsOf(loaded.edition?.id ?? base)
      const price =
        loaded &&
        calculateRosterPrice({ ...savedRosterPriceInput(list), includeUnitLimits: false }, loaded, editions.rulesFor(list.catalogueId))
      if (!loaded || !definitions || !price) {
        count('left, list does not read: picks', candidates.length)
        continue
      }
      const served =
        servedOf && translatesSavedAt(pin.copiedAt, row.updatedAt)
          ? withVsPicks(list, catalogueEditionId(list.catalogueId) ?? pin.rulesVersion, servedOf).picks
          : null
      const found = new Map<number, VsPick>()
      for (const at of candidates) {
        const pick = list.picks[at]!
        const name = loaded.index.definitions.get(pick.entryId)?.name ?? pick.entryId
        const fresh = freshTranslation(list, at)
        const vs = served?.[at]?.vs ?? fresh.vs
        if (served?.[at]?.vs) count(`served translation${fresh.vs && digest(fresh.vs) !== digest(vs) ? ', fresh one differs' : ''}`)
        // The list's own rules version must keep the `vs`, else the pick would read as its catalogue choices anyway.
        const unit = enrolled(list.catalogueId, pick)!
        const current = vsDefinitionsOf(loaded)
        if (!vs) gap(name, `${fresh.outcome}: ${fresh.reason}`)
        else if (current && !vsPickIn(current, unit, vs)) gap(name, 'translation does not read in the list')
        else found.set(at, vs)
      }
      // Drop each pick whose `vs` moves what the list shows, then check again, until what is left moves nothing.
      const before = readOf(list)
      let after = list
      for (;;) {
        after = { ...list, picks: list.picks.map((pick, at) => (found.has(at) ? { ...pick, vs: found.get(at)! } : pick)) }
        if (!found.size) break
        const read = readOf(after)
        const moved = new Map<number, string>()
        read.picks.forEach((pick, at) => {
          const cause = (['points', 'legality', 'simulator', 'sheet'] as const).find((check) => pick[check] !== before.picks[at]![check])
          if (cause) moved.set(at, cause)
        })
        if (!moved.size && read.list === before.list) break
        // A change on a pick that kept its catalogue choices, or on the list alone, is no one pick's: the list keeps them all.
        const blamed =
          [...moved.keys()].every((at) => found.has(at)) && moved.size
            ? moved
            : new Map([...found.keys()].map((at) => [at, read.list === before.list ? 'another pick' : 'list']))
        for (const [at, cause] of blamed) {
          gap(loaded.index.definitions.get(list.picks[at]!.entryId)?.name ?? list.picks[at]!.entryId, `changes ${cause}`)
          count(`left, changes ${cause}: picks`)
          found.delete(at)
        }
      }
      count('picks migrated', found.size)
      if (!found.size) continue
      // The stored picks keep every field and its order; only the migrated ones gain `vs`.
      const stored = JSON.parse(row.picks) as Record<string, unknown>[]
      const migrated = JSON.stringify(stored.map((pick, at) => (found.has(at) ? { ...pick, vs: found.get(at) } : pick)))
      const reread = rosterFromRow({ ...row, picks: migrated })
      if ([...found.keys()].some((at) => digest(reread.picks[at]) !== digest(after.picks[at])))
        count('MISMATCH: a migrated row reads otherwise')
      count('rosters migrated')
      migrations.push({
        rosterId: row.id,
        userId: row.userId,
        updatedAt: Number(row.updatedAt),
        catalogueId: row.catalogueId,
        detachmentId: row.detachmentId ?? null,
        borrowedDetachmentId: row.borrowedDetachmentId ?? null,
        stored: row.picks,
        migrated,
      })
    } catch (error) {
      count(`EXCEPTION: a roster did not read (${error instanceof Error ? error.constructor.name : typeof error})`)
    }
  }

  /** The pick translated whole as `scripts/translateSavedPicks.ts` translates it, in its list. */
  function freshTranslation(list: List, at: number) {
    const loaded = editions.catalogueFor(list.catalogueId)!
    const edition = loaded.edition?.id ?? base!
    const priced = calculateRosterPrice(
      { ...savedRosterPriceInput(list), includeUnitLimits: false },
      loaded,
      editions.rulesFor(list.catalogueId),
    )
    const unit = priced?.units.find((entry) => entry.key === at)
    if (!unit) return { outcome: 'unmatched', reason: 'not priced' } as const
    const retained = list.catalogueId.includes('~')
    const key = (keys: Record<string, string>, id: string) => (retained ? keys[`${edition}~${id}`] : undefined) ?? keys[id]
    const book = list.catalogueId.slice(list.catalogueId.indexOf('~') + 1)
    return translate({
      base: { edition: base!, index: catalogue.index },
      definitions: definitionsOf(edition)!,
      loaded,
      catalogueId: list.catalogueId,
      edition,
      roster: [
        ...[battleSizeSelection(loaded.index, list.limit)].flatMap((selection) => (selection ? [selection] : [])),
        ...rosterDetachments(loaded, list.catalogueId, list.detachmentIds).selections,
      ],
      faction: key(ids.books, book) ?? '',
      detachments: list.detachmentIds.flatMap((id) => key(ids.detachments, id) ?? []),
      battleSize: definitionsOf(edition)!
        .all('battle-size')
        .find((size) => size.data.points === list.limit)?.id,
      pick: list.picks[at]!,
      priced: unit,
      loadout: false,
    })
  }

  fs.mkdirSync('data-dev', { recursive: true })
  fs.writeFileSync(MIGRATION, migrations.map((row) => JSON.stringify(row)).join('\n'), { mode: 0o600 })
  const sortedGaps = [...gaps].toSorted(([a, m], [b, n]) => n - m || a.localeCompare(b))
  fs.writeFileSync('data-dev/saved-pick-migration-gaps.json', `${JSON.stringify(Object.fromEntries(sortedGaps), null, 2)}\n`, {
    mode: 0o600,
  })
  for (const [label, value] of [...counts].toSorted(([a], [b]) => a.localeCompare(b))) console.log(`${label}: ${value}`)
  console.log(`translations: ${pinned ? 'pinned' : bytes ? 'not the pinned file' : 'none, fresh only'}`)
  console.log(`copy captured: ${copiedAt <= pin.copiedAt ? 'before' : 'after'} the pinned translations' copy`)
  console.log(`seconds: ${Math.round((Date.now() - started) / 1000)}`)
  const failures = [...counts.keys()].filter((label) => /^(MISMATCH|EXCEPTION)/.test(label))
  if (failures.length) {
    console.log(`gate failed: ${failures.join(', ')}${values.send ? '; nothing sent' : ''}`)
    process.exitCode = 1
  } else if (values.send) {
    const limit = values.limit ? Number(values.limit) : Infinity
    process.exitCode = await send(migrations.slice(0, limit).map((row) => rewriteOf(row, 'stored')))
  }
}

/** The copy's saved rosters, and the rosters an entry of a sealed event not yet revealed was submitted from. */
async function rostersOf(file: string) {
  const { createInterface } = await import('node:readline')
  const { createGunzip } = await import('node:zlib')
  type Row = Parameters<typeof rosterFromRow>[0]
  const rosters: Row[] = []
  const submitted: { source: string; eventId: string }[] = []
  const revealed = new Set<string>()
  for await (const line of createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue
    const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    for (const row of entry.rows ?? []) {
      if (entry.product === 'rosters')
        rosters.push({ ...row, createdAt: u64(row.createdAt), updatedAt: u64(row.updatedAt) } as unknown as Row)
      if (entry.product === 'sealedEventEntries' && row.rosterId && row.rosterSnapshot)
        submitted.push({ source: JSON.stringify([row.userId, row.rosterId]), eventId: row.eventId as string })
      if (entry.product === 'sealedEvents' && row.revealedAt != null) revealed.add(row.id as string)
    }
  }
  return { rosters, sealedSources: new Set(submitted.filter((row) => !revealed.has(row.eventId)).map((row) => row.source)) }
}

/** Sends rewrites through `rewrite_roster_ids`, 20 a transaction, until one fails or the stop file appears. */
async function send(rewrites: Rewrites) {
  const batches: z.output<typeof rosterIdRewritesSchema>[] = []
  for (let offset = 0; offset < rewrites.length; offset += ROSTER_CONVERSIONS_MAX)
    batches.push(rosterIdRewritesSchema.parse(rewrites.slice(offset, offset + ROSTER_CONVERSIONS_MAX)))
  const totals = { rewritten: 0, sealed: 0, skipped: 0 }
  const sentSchema = z.object({ rewritten: z.number().int().min(0), sealed: z.number().int().min(0), skipped: z.number().int().min(0) })
  let failure: string | undefined
  const database = connect(databaseUrl())
  try {
    for (const rows of batches) {
      if (fs.existsSync(STOP)) {
        failure = `stopped by ${STOP}`
        break
      }
      try {
        // Nothing a read of the list gives changes, so nothing is published.
        const sent = sentSchema.parse(await callProduct(database, () => {}, 'rewrite_roster_ids', [JSON.stringify(rows)]))
        totals.rewritten += sent.rewritten
        totals.sealed += sent.sealed
        totals.skipped += sent.skipped
      } catch (error) {
        // A database error can carry the rows it bound, which name players and their lists, so only its class prints.
        failure = error instanceof Error ? error.constructor.name : typeof error
        break
      }
    }
  } finally {
    await database.$client.end({ timeout: 5 }).catch(() => {})
  }
  const unsent = rewrites.length - totals.rewritten - totals.sealed - totals.skipped
  console.log(
    `sent: ${totals.rewritten} rewritten, ${totals.sealed} sealed sources, ${totals.skipped} saved since the copy, ${unsent} not sent`,
  )
  if (failure) console.log(`send stopped: ${failure}`)
  return failure ? 1 : 0
}
