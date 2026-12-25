import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { z } from 'zod'
import rawPin from '../shared/savedPicks.pin.json' with { type: 'json' }
import rawBattlePin from '../shared/battlePicks.pin.json' with { type: 'json' }
import { type BuiltRoster, fieldedPicks, type LoggedCommand, type Roster } from '../core/battle'
import { catalogueEditionId } from '../core/catalogueEdition'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { historyList } from '../core/historyIds'
import type { RosterPick } from '../core/roster'
import {
  battleArmyKey,
  battlePicksKey,
  type BattlePicks,
  battlePicksSchema,
  savedPickTranslations,
  savedPicksKey,
  savedPicksPinSchema,
  translatesSavedAt,
  withVsLoadout,
  withVsPicks,
} from '../core/savedPicks'
import { canonicalJson } from '../core/text'
import { movedUnitVs, withMovedUnits } from './movedUnitPicks'
import { rosterFromRow } from './rosterPersistence'
import { objectsIn, privateR2Client } from './r2Client'

/**
 * The pinned translations: their SHA-256 names their object in the players' private bucket, which previews and CI hold
 * no key to, and the bytes it must hold.
 */
export const savedPicksPin = savedPicksPinSchema.parse(rawPin)
/**
 * The pinned translations of the armies battles fielded, apart from the saved lists', as their own gate decides them
 * (`scripts/translateBattlePicks.ts`); null until they are published.
 */
export const battlePicksPin = savedPicksPinSchema.nullable().parse(rawBattlePin)

/**
 * One pinned set of frozen translations, `pin` naming its object in the players' private bucket (`objectKey`). Its bytes
 * come verified from this server's copy, else the bucket, then are kept; once loaded it answers by key, and while it
 * loads, none, so a pick then reads as its catalogue choices and nothing waits on the bucket. The first read starts the
 * load; a failed one retries a minute later.
 */
function translationStore<T>(pin: z.infer<typeof savedPicksPinSchema>, objectKey: (sha256: string) => string, parse: (raw: unknown) => T) {
  let loading: Promise<unknown> | undefined
  let loaded: T | undefined
  let retryAt = 0
  async function bytesOf(dataDirectory = process.env.DATA_DIR ?? '/data'): Promise<Uint8Array> {
    const file = path.join(path.resolve(dataDirectory), objectKey(pin.sha256))
    const verified = (bytes: Uint8Array) => hash('sha256', bytes) === pin.sha256
    if (fs.existsSync(file)) {
      const bytes = fs.readFileSync(file)
      if (verified(bytes)) return bytes
      fs.rmSync(file)
    }
    // A local stack reads its own object store, where `scripts/publishBattlePicks.ts` publishes to it.
    const objects = objectsIn(process.env, privateR2Client)
    if (!objects) throw new Error(`${objectKey(pin.sha256)} is unavailable without the private bucket`)
    const bytes = await objects.get(objectKey(pin.sha256))
    if (!bytes) throw new Error(`${objectKey(pin.sha256)} is missing from the private bucket`)
    if (!verified(bytes)) throw new Error(`${objectKey(pin.sha256)} does not match its pin`)
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    fs.writeFileSync(file, bytes, { mode: 0o600 })
    return bytes
  }
  const current = () => {
    if (!loaded && !loading && Date.now() >= retryAt)
      loading = bytesOf()
        .then((bytes) => (loaded = parse(JSON.parse(new TextDecoder().decode(bytes)))))
        .catch((error: unknown) => {
          console.error(`${objectKey(pin.sha256)} failed to load`, error)
          retryAt = Date.now() + 60_000
        })
        .finally(() => (loading = undefined))
    return loaded
  }
  return { bytesOf, current, loading: () => loading }
}

const savedStore = translationStore(savedPicksPin, savedPicksKey, savedPickTranslations)
const battleStore = battlePicksPin && translationStore(battlePicksPin, battlePicksKey, (raw) => battlePicksSchema.parse(raw).armies)

/** The pinned saved-list translations' bytes, verified against the pin. */
export const savedPicksBytes = savedStore.bytesOf

/** The saved-list translations once loaded, else none while they load (`translationStore`). */
export const savedPicks = savedStore.current

/** The saved-list translations, waiting for their load, for a script that must serve lists as players see them. */
export async function loadedSavedPicks() {
  // As in `savedPicksForWrite`: reading first starts the load the wait then reads.
  if (!savedPicks()) await savedStore.loading()
  const loaded = savedPicks()
  if (!loaded) throw new Error(`${savedPicksKey(savedPicksPin.sha256)} did not load`)
  return loaded
}

/**
 * The battle translations once loaded, waiting for their load, for a script that must read battles as players are served
 * them; null while none is pinned.
 */
export async function loadedBattlePicks() {
  if (!battleStore || !battlePicksPin) return null
  // As in `loadedSavedPicks`: reading first starts the load the wait then reads.
  if (!battleStore.current()) await battleStore.loading()
  const loaded = battleStore.current()
  if (!loaded) throw new Error(`${battlePicksKey(battlePicksPin.sha256)} did not load`)
  return loaded
}

/** The translations a record saved (or last changed) at `savedAt` may take: none for one saved after the copy they read. */
const savedPicksFor = (savedAt: number) => (translatesSavedAt(savedPicksPin.copiedAt, savedAt) ? savedPicks() : undefined)

/**
 * The translations a write to a record saved at `savedAt` may keep, waiting up to `waitMs` for a load in progress, as after
 * every start, since the write takes the record past them; none once that passes, so the player's action never waits on
 * the bucket.
 */
async function savedPicksForWrite(savedAt: number, waitMs: number) {
  if (!translatesSavedAt(savedPicksPin.copiedAt, savedAt)) return undefined
  // `savedPicks()` starts the load, so the wait reads the load only after it: read first, a cold start finds none to wait on.
  if (savedPicks()) return savedPicks()
  const loading = savedStore.loading()
  if (!loading) return savedPicks()
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([loading, new Promise((resolve) => (timer = setTimeout(resolve, waitMs)))])
  clearTimeout(timer)
  return savedPicks()
}

/**
 * The rules version a list's picks are keyed in, as the translator read it: its own, else the base the translator ran on,
 * which a plain book ID named then even once a newer base has released.
 */
const rulesVersionOf = (catalogueId: string) => catalogueEditionId(catalogueId) ?? savedPicksPin.rulesVersion

/** `picks` with, as `translatedVs`, the `vs` each of `translated` was given where the pick holds none of its own. */
const withTranslationsFrom = <T extends RosterPick>(picks: readonly T[], translated: readonly RosterPick[]) =>
  picks.map((pick, at) => {
    const vs = translated[at]?.vs
    return pick.vs || !vs ? pick : { ...pick, translatedVs: vs }
  })

/*
 * The served readers below attach a frozen translation, as a pick's `translatedVs`, which no save keeps, only inside a
 * read the caller is already allowed, to the record it returns, and only where that record was last saved before the
 * copy the translations read: a record saved later never takes one, so saving a guessed pick can't reveal whether some
 * list held it. A battle's armies take their own translations (`servedBattleLog`).
 */

/**
 * A saved roster, as `rosterFromRow` reads it, with its picks' translations: the frozen ones, and those the public maps
 * alone read (`withMovedUnits`), which reveal nothing of any list, so they need no date.
 */
export function servedRoster<T extends Parameters<typeof withVsPicks>[0] & { updatedAt: number }>(roster: T): T {
  const translated = withFrozenTranslations(roster)
  const picks = withMovedUnits(translated.catalogueId, translated.picks)
  return picks === translated.picks ? translated : { ...translated, picks }
}

/** A saved roster with its picks' frozen translations alone, the ones a write must keep (`storedWithTranslations`). */
function withFrozenTranslations<T extends Parameters<typeof withVsPicks>[0] & { updatedAt: number }>(roster: T): T {
  const translations = savedPicksFor(roster.updatedAt)
  const rulesVersion = translations && rulesVersionOf(roster.catalogueId)
  if (!translations || !rulesVersion) return roster
  const translated = withVsPicks(roster, rulesVersion, translations)
  return translated === roster ? roster : { ...roster, picks: withTranslationsFrom(roster.picks, translated.picks) }
}

/**
 * A stored roster's picks, as stored and with the translations its owner is served kept as their own `vs`, for a write
 * that would move its version past the copy they read; null when it is served none.
 */
export async function storedWithTranslations(row: Parameters<typeof rosterFromRow>[0], waitMs = 3_000) {
  if (!(await savedPicksForWrite(row.updatedAt, waitMs))) return null
  const roster = rosterFromRow(row)
  const served = withFrozenTranslations(roster)
  if (served === roster) return null
  const stored = JSON.parse(row.picks) as RosterPick[]
  const translated: readonly RosterPick[] = served.picks
  const kept = stored.map((pick, at) => {
    const vs = translated[at]?.translatedVs
    return vs && !pick.vs ? { ...pick, vs } : pick
  })
  return { stored, kept }
}

/** A save's picks, each one it leaves as stored taking the translation kept beside it. */
export const withKeptTranslations = <T extends RosterPick>(picks: readonly T[], held: Awaited<ReturnType<typeof storedWithTranslations>>) =>
  held ? picks.map((pick, at) => (canonicalJson(pick) === canonicalJson(held.stored[at]) ? (held.kept[at] as T) : pick)) : [...picks]

/** A saved unit loadout, as stored, with its units' frozen models and wargear, read as one saved when it was created. */
export function servedLoadout<T extends { catalogueId: string; pick: RosterPick; joined?: readonly RosterPick[]; createdAt: number }>(
  loadout: T,
): T {
  const translations = savedPicksFor(loadout.createdAt)
  // Loadouts keep the maps: `scripts/rewriteRosterIds.ts` rewrites rosters only, so a loadout saved before a map change
  // still holds the IDs it moved.
  const stored = [loadout.pick, ...(loadout.joined ?? [])]
  const read = currentRosterIds({ catalogueId: loadout.catalogueId, detachmentIds: [], picks: stored, updatedAt: loadout.createdAt })
  const rulesVersion = rulesVersionOf(read.catalogueId)
  const [pick, ...joined] = read.picks
  const current = { catalogueId: read.catalogueId, pick: pick!, joined }
  const kept = translations && rulesVersion ? withVsLoadout(current, rulesVersion, translations) : current
  const translated = [kept.pick, ...kept.joined].map((held) => (held.vs ? held : { ...held, vs: movedUnitVs(read.catalogueId, held) }))
  if (!translated.some((held, at) => held.vs && !stored[at]!.vs)) return loadout
  const [own, ...rest] = withTranslationsFrom(stored, translated)
  return { ...loadout, pick: own!, ...(loadout.joined ? { joined: rest } : {}) }
}

/**
 * A sealed list, as its entry stores it, with its picks' frozen translations, read as fielded when it was submitted. An
 * entry with no submission time has no time it last changed, so it takes none.
 */
export function servedSealedRoster(roster: Roster, submittedAt: number | null): Roster {
  const built = roster.built
  const translations = built?.picks && submittedAt !== null && savedPicksFor(submittedAt)
  if (!built?.picks || !translations) return roster
  const read = historyList({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks: built.picks })
  const rulesVersion = rulesVersionOf(read.catalogueId)
  const translated = rulesVersion ? withVsPicks(read, rulesVersion, translations) : read
  return translated === read ? roster : { ...roster, built: { ...built, picks: withTranslationsFrom(built.picks, translated.picks) } }
}

/** An army as the battle gate read it, through the history reader, digested as `battlePicksSchema`'s `of`. */
export const armyReadDigest = ({
  catalogueId,
  detachmentIds,
  picks,
}: {
  catalogueId: string
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
}) => hash('sha256', canonicalJson({ catalogueId, detachmentIds, picks }))

/**
 * A battle's log with each army the battle gate translated given its picks' frozen translations as their own `vs`, so
 * every read of the army reads them as VS picks. The simulator reads them only for an army with no combat freeze: a
 * freeze, the command's own or the battle's cache, still answers it (`fieldedCombat`). The fold reads no pick's `vs`,
 * so the battle it folds is the same; a pick with none, refused or not yet published, keeps its catalogue choices. An
 * army takes only the translation kept for its own battle and place in the log, and only while it reads as the gate
 * read it, so fielding a guessed pick never takes one and can't reveal whether some army held it.
 */
export function servedBattleLog<T extends LoggedCommand>(battleId: string, log: readonly T[]): readonly T[] {
  const armies = battleStore?.current()
  if (!armies) return log
  return log.map((entry) => {
    const built = entry.command.kind === 'attach-roster' ? entry.command.roster.built : undefined
    const served = built && servedBuilt(armies, battleId, entry.seq, built)
    if (!served || served === built || entry.command.kind !== 'attach-roster') return entry
    return { ...entry, command: { ...entry.command, roster: { ...entry.command.roster, built: served } } }
  })
}

/**
 * The army command `seq` of `battleId` fielded, as `servedBattleLog` serves it from `armies`, the battle translations:
 * `built` itself where they keep none for it or it no longer reads as the gate read it.
 */
export function servedBuilt<B extends Pick<BuiltRoster, 'catalogueId' | 'detachmentIds' | 'picks' | 'printedDefaults'>>(
  armies: BattlePicks['armies'] | null | undefined,
  battleId: string,
  seq: number,
  built: B,
): B {
  const army = armies?.[battleArmyKey(battleId, seq)]
  const picks = army && fieldedPicks(built)
  if (!army || !built.picks || !picks) return built
  if (armyReadDigest(historyList({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })) !== army.of)
    return built
  return { ...built, picks: built.picks.map((pick, at) => (pick.vs || !army.picks[at] ? pick : { ...pick, vs: army.picks[at] })) }
}
