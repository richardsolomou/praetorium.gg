import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { z } from 'zod'
import rawPin from '../shared/savedPicks.pin.json' with { type: 'json' }
import rawBattlePin from '../shared/battlePicks.pin.json' with { type: 'json' }
import { fieldedPicks, type LoggedCommand, type Roster } from '../core/battle'
import { catalogueEditionId } from '../core/catalogueEdition'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { historyList } from '../core/historyIds'
import type { RosterPick } from '../core/roster'
import {
  battlePicksKey,
  type SavedPickTranslations,
  savedPickTranslations,
  savedPicksKey,
  savedPicksPinSchema,
  translatesSavedAt,
  withVsLoadout,
  withVsPicks,
} from '../core/savedPicks'
import { canonicalJson } from '../core/text'
import { rosterFromRow } from './rosterPersistence'
import { objectsIn, privateR2Client } from './r2Client'

/**
 * The pinned translations: their SHA-256 names their object in the players' private bucket, which previews and CI hold
 * no key to, and the bytes it must hold.
 */
export const savedPicksPin = savedPicksPinSchema.parse(rawPin)
/**
 * The pinned translations of the picks battles fielded, apart from the saved lists', as their own gate decides them
 * (`scripts/translateBattlePicks.ts`); null until they are published.
 */
export const battlePicksPin = savedPicksPinSchema.nullable().parse(rawBattlePin)

/**
 * One pinned set of frozen translations, `pin` naming its object in the players' private bucket (`objectKey`). Its bytes
 * come verified from this server's copy, else the bucket, then are kept; once loaded it answers by key, and while it
 * loads, none, so a pick then reads as its catalogue choices and nothing waits on the bucket. The first read starts the
 * load; a failed one retries a minute later.
 */
function translationStore(pin: z.infer<typeof savedPicksPinSchema>, objectKey: (sha256: string) => string) {
  let loading: Promise<unknown> | undefined
  let loaded: SavedPickTranslations | undefined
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
        .then((bytes) => (loaded = savedPickTranslations(JSON.parse(new TextDecoder().decode(bytes)))))
        .catch((error: unknown) => {
          console.error(`${objectKey(pin.sha256)} failed to load`, error)
          retryAt = Date.now() + 60_000
        })
        .finally(() => (loading = undefined))
    return loaded
  }
  return { bytesOf, current, loading: () => loading }
}

const savedStore = translationStore(savedPicksPin, savedPicksKey)
const battleStore = battlePicksPin && translationStore(battlePicksPin, battlePicksKey)

/** The pinned saved-list translations' bytes, verified against the pin. */
export const savedPicksBytes = savedStore.bytesOf

/** The saved-list translations once loaded, else none while they load (`translationStore`). */
export const savedPicks = savedStore.current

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
const rulesVersionOf = (catalogueId: string, pin: { rulesVersion: string } = savedPicksPin) =>
  catalogueEditionId(catalogueId) ?? pin.rulesVersion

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
 * list held it. A battle's log takes its own translations (`servedBattleLog`).
 */

/** A saved roster, as `rosterFromRow` reads it, with its picks' frozen translations. */
export function servedRoster<T extends Parameters<typeof withVsPicks>[0] & { updatedAt: number }>(roster: T): T {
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
  const served = servedRoster(roster)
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
  if (!translations) return loadout
  // Loadouts keep the maps: `scripts/rewriteRosterIds.ts` rewrites rosters only, so a loadout saved before a map change
  // still holds the IDs it moved.
  const stored = [loadout.pick, ...(loadout.joined ?? [])]
  const read = currentRosterIds({ catalogueId: loadout.catalogueId, detachmentIds: [], picks: stored, updatedAt: loadout.createdAt })
  const rulesVersion = rulesVersionOf(read.catalogueId)
  if (!rulesVersion) return loadout
  const [pick, ...joined] = read.picks
  const kept = withVsLoadout({ catalogueId: read.catalogueId, pick: pick!, joined }, rulesVersion, translations)
  const [own, ...rest] = withTranslationsFrom(stored, [kept.pick, ...(kept.joined ?? [])])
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

/**
 * A battle's log with each army fielded before the copy the battle translations read given its picks' frozen
 * translations as their own `vs`, so every read of the army, the simulator's included, reads them as VS picks. The fold
 * reads no pick's `vs`, so the battle it folds is the same; a pick with none, refused or not yet published, keeps its
 * catalogue choices. Only a read the caller is already allowed serves it, and an army fielded since the copy never takes
 * one, so fielding a guessed pick can't reveal whether some army held it.
 */
export function servedBattleLog<T extends LoggedCommand>(log: readonly T[]): readonly T[] {
  const fielded = (entry: T) =>
    entry.command.kind === 'attach-roster' && battlePicksPin && translatesSavedAt(battlePicksPin.copiedAt, entry.at)
      ? entry.command.roster.built
      : undefined
  const translations = battlePicksPin && log.some((entry) => fielded(entry)?.picks?.length) ? battleStore?.current() : undefined
  if (!translations || !battlePicksPin) return log
  return log.map((entry) => {
    const built = fielded(entry)
    const picks = built && fieldedPicks(built)
    if (!built?.picks || !picks || entry.command.kind !== 'attach-roster') return entry
    // Keyed as the battle reads the army, its IDs through the history reader, as the gate keyed it.
    const read = historyList({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
    const translated = withVsPicks(read, rulesVersionOf(read.catalogueId, battlePicksPin), translations)
    if (translated === read) return entry
    const own = built.picks.map((pick, at) => {
      const vs = translated.picks[at]?.vs
      return pick.vs || !vs ? pick : { ...pick, vs }
    })
    return { ...entry, command: { ...entry.command, roster: { ...entry.command.roster, built: { ...built, picks: own } } } }
  })
}
