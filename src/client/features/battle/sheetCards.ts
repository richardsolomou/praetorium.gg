import type { MissionAward } from '../../missionText'
import type { DueCard } from '../../scoring'

/** How many times each payout on a card was taken. Zero throughout is "did not score". */
export type ScoringAnswers = Record<string, number[]>

/**
 * A card as the sheet asks it. A primary's end-of-battle payouts are asked apart from
 * the round's, under a key of their own, since the round's cap does not hold them back
 * and a press on one of the round's rows would otherwise answer them too. A part keeps
 * the card it came from and its rows' places in it, since drafts are saved in that shape.
 */
export type SheetCard = DueCard & { cardKey: string; endOfBattle?: true; whole?: { awards: readonly MissionAward[]; at: number[] } }

export const isFinal = (award: MissionAward) => award.trigger.timing === 'end-of-battle'

export function askFinalApart(cards: readonly DueCard[]): SheetCard[] {
  return cards.flatMap((card): SheetCard[] => {
    if (card.category !== 'primary' || !card.awards.some(isFinal)) return [{ ...card, cardKey: card.key }]
    const part = (final: boolean) => {
      const at = card.awards.flatMap((award, index) => (isFinal(award) === final ? [index] : []))
      return {
        ...card,
        cardKey: card.key,
        awards: at.map((index) => card.awards[index]!),
        awardIndexes: at.map((index) => card.awardIndexes[index]!),
        whole: { awards: card.awards, at },
      }
    }
    const round = part(false)
    return [...(round.awards.length ? [round] : []), { ...part(true), key: `${card.key}:end-of-battle`, endOfBattle: true as const }]
  })
}

/**
 * The sheet's answers from a saved draft. A split card's draft stays in the unsplit card's
 * shape under its own key, as clients from before the split save and read it, so every
 * client at the battle reads the same presses; the end-of-battle key only marks that part
 * answered while the round's rows are not. An answer counts while its card asks the same
 * number of payouts.
 */
export function sheetAnswers(cards: readonly SheetCard[], saved: ScoringAnswers | undefined): ScoringAnswers {
  if (!saved) return {}
  return Object.fromEntries(
    cards.flatMap((card) => {
      const own = saved[card.key]?.length === card.awards.length ? saved[card.key] : undefined
      if (!card.whole) return own ? [[card.key, own]] : []
      const { awards, at } = card.whole
      const unsplit = saved[card.cardKey]?.length === awards.length ? saved[card.cardKey] : undefined
      const projected = unsplit && at.map((index) => unsplit[index] ?? 0)
      if (!card.endOfBattle) return projected ? [[card.key, projected]] : []
      const alone = !cards.some((other) => other.cardKey === card.cardKey && !other.endOfBattle)
      const answered = own || (projected && (alone || projected.some(Boolean)))
      return answered ? [[card.key, projected ?? own!]] : []
    }),
  )
}

/** The draft to save for the sheet's answers, in the shape {@link sheetAnswers} reads. */
export function savedAnswers(cards: readonly SheetCard[], answers: ScoringAnswers): ScoringAnswers {
  const saved: ScoringAnswers = {}
  for (const card of cards) {
    const answer = answers[card.key]
    if (!answer) continue
    saved[card.key] = answer
    if (!card.whole) continue
    const parts = cards.filter((other) => other.cardKey === card.cardKey)
    // The unsplit key carries the round's rows, so it is written once they are answered, or when there are none.
    if (!parts.every((part) => part.endOfBattle || answers[part.key])) continue
    const unsplit = card.whole.awards.map(() => 0)
    for (const part of parts) part.whole!.at.forEach((index, row) => (unsplit[index] = answers[part.key]?.[row] ?? 0))
    saved[card.cardKey] = unsplit
  }
  return saved
}
