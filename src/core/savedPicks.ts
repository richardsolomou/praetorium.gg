import { z } from 'zod'
import { vsPickSchema } from './commands'
import { fnv1a64 } from './fnv1a64'
import type { RosterPick, VsPick } from './roster'

/**
 * Frozen whole-pick translations: each saved BSData pick of a datasheet VS Data defines exactly, by `savedPickKey`, to
 * the `VsPick` it stands for, checked by VS Data's own checker when frozen, from one production copy; a pick with none
 * stays on BSData. Strict, so it can hold nothing but a pick's content key and its VS Data IDs.
 */
const savedPicksSchema = z.strictObject({
  format: z.literal('praetorium.saved-picks.v1'),
  picks: z.record(z.string().regex(/^[0-9a-f]{16}$/), vsPickSchema.strict()),
})

/** The published translations' object in the players' private bucket, by their SHA-256. */
export const savedPicksKey = (sha256: string) => `saved-picks/${sha256}.json`
/** The published translations of the armies battles fielded, apart from the saved lists', in the same bucket. */
export const battlePicksKey = (sha256: string) => `battle-picks/${sha256}.json`

/**
 * Frozen translations of the armies battles fielded, by `battleArmyKey` of the command that fielded each: `of`, a digest
 * of the army as the gate read it, and the `VsPick` each pick it kept stands for, by its position. A battle's log is only
 * ever appended to, so an army takes its own translation and no other.
 */
export const battlePicksSchema = z.strictObject({
  format: z.literal('praetorium.battle-picks.v1'),
  armies: z.record(
    z.string(),
    z.strictObject({ of: z.string().regex(/^[0-9a-f]{64}$/), picks: z.record(z.string().regex(/^\d+$/), vsPickSchema.strict()) }),
  ),
})
export type BattlePicks = z.infer<typeof battlePicksSchema>
/** The army a battle's command `seq` fielded, as `battlePicksSchema` keys it. */
export const battleArmyKey = (battleId: string, seq: number) => `${battleId}/${seq}`

/** The published translations' address: the object `saved-picks/<sha256>.json` in the players' private bucket. */
export const savedPicksPinSchema = z.strictObject({
  format: z.literal('praetorium.saved-picks-pin.v1'),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /**
   * When the backup the translations were made from captured the database, before its freeze: nothing saved after it is
   * in that copy, so a translation attaches only to a record saved before it and unchanged since.
   */
  copiedAt: z.iso.datetime(),
  /**
   * The rules version the copy's lists on a plain book ID keyed their picks in: the base when the translator ran. A plain
   * ID names whichever version is the base now, so once a new base releases, a reader keys such a list in this one, as
   * the conversion keeps a retired version's translations.
   */
  rulesVersion: z.string().min(1),
})

/**
 * Whether a record saved (or last changed) at `savedAt` may take the translations of a copy taken at `copiedAt`. A record
 * saved later never does, so saving a guessed pick can't reveal whether some private list held it.
 */
export const translatesSavedAt = (copiedAt: string, savedAt: number) => savedAt <= Date.parse(copiedAt)

/** Where a pick stands: its rules version, its list's (or loadout's) book, and the list's Detachments. */
export type PickContext = { rulesVersion: string; catalogueId: string; detachmentIds: readonly string[] }

/** A frozen translation by key, whichever store holds them. */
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
 * A stored pick's key: everything that decides how it builds, in its rules version, book and Detachments, and nothing a
 * player names, notes, attaches or embarks. Read it on the pick as `currentRosterIds` or the history reader (`historyList`) gives it.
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

/** The pick as the builder prices and edits it: its own `vs`, else the translation it was served. */
export function withHeldVs<T extends RosterPick>({ translatedVs, ...pick }: T): Omit<T, 'translatedVs'> {
  return translatedVs && !pick.vs ? { ...pick, vs: translatedVs } : pick
}

/** The pick as it is stored, without a translation it was served. */
export const withoutTranslation = <T extends RosterPick>({ translatedVs: _translatedVs, ...pick }: T): Omit<T, 'translatedVs'> => pick

export function savedPickTranslations(raw: unknown): SavedPickTranslations {
  const picks = new Map(Object.entries(savedPicksSchema.parse(raw).picks))
  return (key) => picks.get(key)
}

/** The list with each pick's frozen translation attached as `vs`; a pick that holds its own keeps it, and nothing else changes. */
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

/**
 * A saved loadout with each of its units' frozen models and wargear attached, all a loadout keeps by VS Data IDs. Read
 * it as the freeze did: through `currentRosterIds` with no Detachments, dated by when it was saved.
 */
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
