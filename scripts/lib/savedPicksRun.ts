import { z } from 'zod'
import { savedPickTranslations, savedPicksPinSchema, savedPicksSchema } from '../../src/core/savedPicks'

/**
 * One translator run's local output, written only once every part of it is read: the copy's capture time, the key of
 * every catalogue pick its live records hold, and the translations. It names no list, but is derived from players' lists, so it
 * stays in `data-dev`.
 */
export const savedPicksRunSchema = z.strictObject({
  copiedAt: savedPicksPinSchema.shape.copiedAt,
  /** The base rules version, which the copy's lists on a plain book ID keyed their picks in. */
  rulesVersion: savedPicksPinSchema.shape.rulesVersion,
  live: z.array(z.string().regex(/^[0-9a-f]{16}$/)),
  /** Keys two of the copy's picks translate differently, frozen for none and left for the final publication to settle. */
  disputed: z.array(z.string().regex(/^[0-9a-f]{16}$/)),
  translations: savedPicksSchema,
})

/**
 * The rules version a list of `catalogueId` keys its picks under: the version its catalogue loads as, never another's,
 * so a key the copy holds is the key a reader computes. A list whose catalogue does not load stops the run.
 */
export function rulesVersionOf(catalogueId: string, loaded: { edition?: { id: string } } | null, baseEdition: string) {
  const named = catalogueId.includes('~') ? catalogueId.slice(0, catalogueId.indexOf('~')) : null
  if (!loaded || (named !== null && loaded.edition?.id !== named))
    throw new Error(`a list of ${catalogueId} does not load as its own rules version`)
  return loaded.edition?.id ?? baseEdition
}
export const SAVED_PICKS_RUN = 'data-dev/saved-picks.json'

/** A run's translations by pick key, from the file `translateSavedPicks.ts` writes. */
export const runTranslations = (raw: unknown) => savedPickTranslations(savedPicksRunSchema.parse(raw).translations)

const pickKey = z.string().regex(/^[0-9a-f]{16}$/)
/**
 * One battle translator run's local output (`scripts/translateBattlePicks.ts`): the copy's capture time, every key a
 * fielded army's catalogue pick of an enrolled unit holds, and two sets of translations, the gate's strict one and the
 * one that also takes the changes `accepts` names, for the publish step to choose between. It names no battle, but is
 * derived from players' armies, so it stays in `data-dev`.
 */
export const battlePicksRunSchema = z.strictObject({
  copiedAt: savedPicksPinSchema.shape.copiedAt,
  rulesVersion: savedPicksPinSchema.shape.rulesVersion,
  held: z.array(pickKey),
  accepts: z.array(z.string()),
  strict: savedPicksSchema,
  accepted: savedPicksSchema,
})
export const BATTLE_PICKS_RUN = 'data-dev/battle-picks.json'
