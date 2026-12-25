import type { AwardTrigger } from './scoring'

export const title = (value: string) => value.replaceAll('-', ' ').replaceAll(/\b\w/g, (letter) => letter.toLocaleUpperCase())

/** When an award is claimed, in the words a mission card's page, the scoring prompt and the Discord bot share. */
export function timingLabel(trigger: AwardTrigger) {
  if (trigger.timing === 'end-of-battle') return 'End of battle'
  if (trigger.timing === 'end-of-turn-or-final-round') return 'End of your opponent’s turn or the fifth battle round'
  if (trigger.timing === 'when-met') return 'As soon as it happens'
  const owner =
    trigger.playerTurn === 'your-turn'
      ? 'your'
      : trigger.playerTurn === 'opponent-turn'
        ? 'your opponent’s'
        : trigger.playerTurn === 'either'
          ? 'either player’s'
          : null
  if (trigger.timing === 'end-of-turn') return `End of ${owner ? `${owner} ` : ''}turn`
  if (trigger.timing === 'end-of-phase')
    return `End of ${owner ? `${owner} ` : ''}${trigger.phase ? `${title(trigger.phase)} phase` : 'phase'}`
  return [
    trigger.timing ? title(trigger.timing) : null,
    trigger.phase ? `${title(trigger.phase)} phase` : null,
    owner ? `${title(owner)} turn` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function roundLabel(trigger: AwardTrigger): string | null {
  if (trigger.timing === 'end-of-battle') return null
  const { roundMin: min, roundMax: max } = trigger
  if (min === null && max === null) return 'Any battle round'
  if (min === null && max === 2) return 'First & second battle rounds'
  if (min !== null && max !== null && min === max) return `Battle round ${min}`
  if (min !== null && max !== null) return `Battle rounds ${min}–${max}`
  if (min !== null) return `Battle round ${min} onwards`
  return `Through battle round ${max}`
}

/** When an award is claimed, every moment of it, for a line of text. */
export const momentsLabel = (triggers: readonly AwardTrigger[]) =>
  triggers.map((trigger) => [timingLabel(trigger), roundLabel(trigger)].filter(Boolean).join(' · ')).join(' or ')
