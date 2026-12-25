import { z } from 'zod'
import { vsPickSchema } from './commands'
import { fnv1a64 } from './fnv1a64'
import type { RosterPick, VsPick } from './roster'

/**
 * Each saved BSData pick by `savedPickKey` and the `VsPick` it stands for, checked by VS Data's checker when frozen;
 * strict, so it can hold nothing but a pick's content key and VS Data IDs.
 */
const savedPicksSchema = z.strictObject({
  format: z.literal('praetorium.saved-picks.v1'),
  picks: z.record(z.string().regex(/^[0-9a-f]{16}$/), vsPickSchema.strict()),
})

/** An object in the players' private bucket. */
export const savedPicksKey = (sha256: string) => `saved-picks/${sha256}.json`
/** Kept apart from the saved lists' translations, in the same bucket. */
export const battlePicksKey = (sha256: string) => `battle-picks/${sha256}.json`

/**
 * By `battleArmyKey`, with `of` a digest of the army as the gate read it; a battle's log is only ever appended to, so an
 * army takes its own translation and no other.
 */
export const battlePicksSchema = z.strictObject({
  format: z.literal('praetorium.battle-picks.v1'),
  armies: z.record(
    z.string(),
    z.strictObject({ of: z.string().regex(/^[0-9a-f]{64}$/), picks: z.record(z.string().regex(/^\d+$/), vsPickSchema.strict()) }),
  ),
})
export type BattlePicks = z.infer<typeof battlePicksSchema>
/** `seq` is the command that fielded the army. */
export const battleArmyKey = (battleId: string, seq: number) => `${battleId}/${seq}`

export const savedPicksPinSchema = z.strictObject({
  format: z.literal('praetorium.saved-picks-pin.v1'),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** When the backup captured the database: a translation attaches only to a record saved before it and unchanged since. */
  copiedAt: z.iso.datetime(),
  /**
   * The base version when the translator ran, which lists on a plain book ID are keyed in, as a plain ID names whichever
   * version is the base now.
   */
  rulesVersion: z.string().min(1),
})

/** A record saved after the copy never does, so saving a guessed pick can't reveal whether some private list held it. */
export const translatesSavedAt = (copiedAt: string, savedAt: number) => savedAt <= Date.parse(copiedAt)

/** `catalogueId` is its list's or loadout's book. */
export type PickContext = { rulesVersion: string; catalogueId: string; detachmentIds: readonly string[] }

export type SavedPickTranslations = (key: string) => VsPick | undefined

const sortedKeys = (value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value)
          .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([key, inner]) => [key, sortedKeys(inner)]),
      )
    : value

/**
 * Hashes everything that decides how a pick builds and nothing a player names, notes, attaches or embarks; read it on the
 * pick as `currentRosterIds` or `historyList` gives it.
 */
export function savedPickKey(context: PickContext, pick: RosterPick) {
  const book = bookOf(context.catalogueId)
  // Spellings that build alike key alike: an allied book that is the list's own, a toggle off, an empty record.
  const allied = pick.catalogueId && bookOf(pick.catalogueId) !== book ? bookOf(pick.catalogueId) : null
  const toggles = Object.fromEntries(Object.entries(pick.toggles ?? {}).filter(([, on]) => on))
  const filled = <T extends object>(value: T | undefined) => (value && Object.keys(value).length ? value : null)
  return fnv1a64(
    JSON.stringify(
      sortedKeys({
        rulesVersion: context.rulesVersion,
        book,
        detachments: context.detachmentIds.toSorted(),
        pick: {
          entryId: pick.entryId,
          catalogueId: allied,
          models: pick.models ?? null,
          choices: filled(pick.choices),
          spreads: filled(pick.spreads),
          toggles: filled(toggles),
          floor: pick.floor ?? null,
        },
      }),
    ),
  )
}

const bookOf = (catalogueId: string) => catalogueId.slice(catalogueId.indexOf('~') + 1)

/** Its own `vs`, else the translation it was served. */
export function withHeldVs<T extends RosterPick>({ translatedVs, ...pick }: T): Omit<T, 'translatedVs'> {
  return translatedVs && !pick.vs ? { ...pick, vs: translatedVs } : pick
}

export const withoutTranslation = <T extends RosterPick>({ translatedVs: _translatedVs, ...pick }: T): Omit<T, 'translatedVs'> => pick

export function savedPickTranslations(raw: unknown): SavedPickTranslations {
  const picks = new Map(Object.entries(savedPicksSchema.parse(raw).picks))
  return (key) => picks.get(key)
}

/** A pick that holds its own `vs` keeps it. */
export function withVsPicks<T extends { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] }>(
  list: T,
  rulesVersion: string,
  translationOf: SavedPickTranslations,
): T {
  const context = { rulesVersion, catalogueId: list.catalogueId, detachmentIds: list.detachmentIds }
  let attached = false
  const picks = list.picks.map((pick) => {
    const vs = pick.vs ? undefined : translationOf(savedPickKey(context, pick))
    if (!vs) return pick
    attached = true
    return { ...pick, vs }
  })
  return attached ? { ...list, picks } : list
}

/** Read the loadout as the freeze did: through `currentRosterIds` with no Detachments, dated by when it was saved. */
export function withVsLoadout<T extends { catalogueId: string; pick: RosterPick; joined?: readonly RosterPick[] }>(
  loadout: T,
  rulesVersion: string,
  translationOf: SavedPickTranslations,
): T {
  const read = (pick: RosterPick) => {
    const vs = pick.vs
      ? undefined
      : translationOf(savedPickKey({ rulesVersion, catalogueId: loadout.catalogueId, detachmentIds: [] }, pick))
    return vs ? { ...pick, vs: { models: vs.models, options: vs.options } } : pick
  }
  return { ...loadout, pick: read(loadout.pick), ...(loadout.joined ? { joined: loadout.joined.map(read) } : {}) }
}
