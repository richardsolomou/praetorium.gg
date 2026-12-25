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
 * Its SHA-256 names the object in the players' private bucket, which previews and CI hold no key to, and the bytes it
 * must hold.
 */
export const savedPicksPin = savedPicksPinSchema.parse(rawPin)
/** Decided by a gate of their own, apart from the saved lists'; null until they are published. */
export const battlePicksPin = savedPicksPinSchema.nullable().parse(rawBattlePin)

/**
 * While a set loads it answers none, so a pick reads as its catalogue choices and nothing waits on the bucket; the
 * first read starts the load, and a failed one retries a minute later.
 */
function translationStore<T>(pin: z.infer<typeof savedPicksPinSchema>, objectKey: (sha256: string) => string, parse: (raw: unknown) => T) {
  let loading: Promise<unknown> | undefined
  let loaded: T | undefined
  let retryAt = 0
  async function bytesOf(): Promise<Uint8Array> {
    const file = path.join(path.resolve(process.env.DATA_DIR ?? '/data'), objectKey(pin.sha256))
    const verified = (bytes: Uint8Array) => hash('sha256', bytes) === pin.sha256
    if (fs.existsSync(file)) {
      const bytes = fs.readFileSync(file)
      if (verified(bytes)) return bytes
      fs.rmSync(file)
    }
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
  return { current, loading: () => loading }
}

const savedStore = translationStore(savedPicksPin, savedPicksKey, savedPickTranslations)
const battleStore = battlePicksPin && translationStore(battlePicksPin, battlePicksKey, (raw) => battlePicksSchema.parse(raw).armies)

export const savedPicks = savedStore.current

/** For a script that must serve lists as players see them. */
export async function loadedSavedPicks() {
  // Reading first starts the load the wait then reads.
  if (!savedPicks()) await savedStore.loading()
  const loaded = savedPicks()
  if (!loaded) throw new Error(`${savedPicksKey(savedPicksPin.sha256)} did not load`)
  return loaded
}

/** None for a record saved after the copy the translations read. */
const savedPicksFor = (savedAt: number) => (translatesSavedAt(savedPicksPin.copiedAt, savedAt) ? savedPicks() : undefined)

/**
 * Waits up to `waitMs` for a load in progress, since the write takes the record past its translations, then gives up,
 * so the player's action never waits on the bucket.
 */
async function savedPicksForWrite(savedAt: number, waitMs: number) {
  if (!translatesSavedAt(savedPicksPin.copiedAt, savedAt)) return undefined
  // Reading first starts the load, or a cold start would find none to wait on.
  if (savedPicks()) return savedPicks()
  const loading = savedStore.loading()
  if (!loading) return savedPicks()
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([loading, new Promise((resolve) => (timer = setTimeout(resolve, waitMs)))])
  clearTimeout(timer)
  return savedPicks()
}

/** As the translator read it: a plain book ID names the base it ran on, even once a newer base has released. */
const rulesVersionOf = (catalogueId: string) => catalogueEditionId(catalogueId) ?? savedPicksPin.rulesVersion

/** Only where the pick holds no `vs` of its own. */
const withTranslationsFrom = <T extends RosterPick>(picks: readonly T[], translated: readonly RosterPick[]) =>
  picks.map((pick, at) => {
    const vs = translated[at]?.vs
    return pick.vs || !vs ? pick : { ...pick, translatedVs: vs }
  })

/* A frozen translation is attached as `translatedVs`, which no save keeps, only inside a read the caller is already
   allowed and only to a record last saved before the copy the translations read, so saving a guessed pick can't reveal
   whether some list held it. */

/** The translations the public maps alone read (`withMovedUnits`) reveal nothing of any list, so they need no date. */
export function servedRoster<T extends Parameters<typeof withVsPicks>[0] & { updatedAt: number }>(roster: T): T {
  const translated = withFrozenTranslations(roster)
  const picks = withMovedUnits(translated.catalogueId, translated.picks)
  return picks === translated.picks ? translated : { ...translated, picks }
}

/** Without the public maps' translations: only these must a write keep (`storedWithTranslations`). */
function withFrozenTranslations<T extends Parameters<typeof withVsPicks>[0] & { updatedAt: number }>(roster: T): T {
  const translations = savedPicksFor(roster.updatedAt)
  const rulesVersion = translations && rulesVersionOf(roster.catalogueId)
  if (!translations || !rulesVersion) return roster
  const translated = withVsPicks(roster, rulesVersion, translations)
  return translated === roster ? roster : { ...roster, picks: withTranslationsFrom(roster.picks, translated.picks) }
}

/** For a write that would move the record past the copy its translations read; null when it is served none. */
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

/** Each pick the save leaves as stored takes the translation kept beside it. */
export const withKeptTranslations = <T extends RosterPick>(picks: readonly T[], held: Awaited<ReturnType<typeof storedWithTranslations>>) =>
  held ? picks.map((pick, at) => (canonicalJson(pick) === canonicalJson(held.stored[at]) ? (held.kept[at] as T) : pick)) : [...picks]

/** Read as saved when it was created. */
export function servedLoadout<T extends { catalogueId: string; pick: RosterPick; joined?: readonly RosterPick[]; createdAt: number }>(
  loadout: T,
): T {
  const translations = savedPicksFor(loadout.createdAt)
  // `scripts/rewriteRosterIds.ts` rewrites rosters only, so a loadout saved before a map change still holds the IDs it
  // moved.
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

/** Read as fielded when it was submitted; an entry with no submission time takes none. */
export function servedSealedRoster(roster: Roster, submittedAt: number | null): Roster {
  const built = roster.built
  const translations = built?.picks && submittedAt !== null && savedPicksFor(submittedAt)
  if (!built?.picks || !translations) return roster
  const read = historyList({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks: built.picks })
  const rulesVersion = rulesVersionOf(read.catalogueId)
  const translated = rulesVersion ? withVsPicks(read, rulesVersion, translations) : read
  return translated === read ? roster : { ...roster, built: { ...built, picks: withTranslationsFrom(built.picks, translated.picks) } }
}

/** Matches `battlePicksSchema`'s `of`. */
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
 * An army takes only the translation kept for its own battle and place in the log, and only while it reads as the gate
 * read it, so fielding a guessed pick can't reveal whether some army held it; the fold reads no pick's `vs`, and a
 * combat freeze still answers the simulator first (`fieldedCombat`).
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

/** `built` itself where the translations keep none for it or it no longer reads as the gate read it. */
function servedBuilt<B extends Pick<BuiltRoster, 'catalogueId' | 'detachmentIds' | 'picks' | 'printedDefaults'>>(
  armies: BattlePicks['armies'],
  battleId: string,
  seq: number,
  built: B,
): B {
  const army = armies[battleArmyKey(battleId, seq)]
  const picks = army && fieldedPicks(built)
  if (!army || !built.picks || !picks) return built
  if (armyReadDigest(historyList({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })) !== army.of)
    return built
  return { ...built, picks: built.picks.map((pick, at) => (pick.vs || !army.picks[at] ? pick : { ...pick, vs: army.picks[at] })) }
}
