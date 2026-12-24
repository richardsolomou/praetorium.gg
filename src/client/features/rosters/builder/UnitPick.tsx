import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { type BattleChoice, battleChipLabels } from '../../../../core/battleChoices'
import { formatList } from '../../../../core/text'
import { unitPickLasts } from '../../../../core/unitChoicePicks'
import { pressedClass } from '../../../components/pressedClass'
import type { UnitPickShown } from './BattleChoices'
import type { PickWindow, UnitPickGroup } from '../../../../core/unitChoicePicks'

const smallChip = `${pressedClass} min-h-6 px-1.5 py-0`

/**
 * A unit's own picks of an army-wide rule under the army's on its datasheet, one for each ability or Enhancement giving
 * one, named by it, as "Strategic Acumen, this unit only": only the options the unit may take, its pick now pressed, and
 * one line saying whether it replaces the army's pick or adds to it, and for how long. A unit held to some options says
 * so whatever the army picks, and one with no pick VS Data records can open one For this unit. `onPress` is absent where
 * this device only reads the unit, as the opponent's does.
 */
export function UnitPick({
  choice,
  shown,
  onPress,
  onOpen,
}: {
  choice: BattleChoice
  shown: UnitPickShown
  onPress?: ((index: number, label: string) => void) | undefined
  onOpen?: (() => void) | undefined
}) {
  const rule = choice.rule.name
  const short = battleChipLabels(rule, choice.options)
  const named = (labels: readonly string[]) => formatList(labels.map((label) => short.get(label) ?? label))
  const { groups, armyPick, restriction } = shown
  const held = restriction ? (
    <p className="text-xs text-dim">
      {named(restriction.only)} only, from {restriction.source}
    </p>
  ) : null
  if (!groups.length)
    return !held && !onOpen ? null : (
      <div className="flex flex-col items-start gap-1.5">
        {held}
        {onOpen ? (
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-parchment" onClick={onOpen}>
            <Plus className="size-3.5" aria-hidden /> For this unit
          </Button>
        ) : null}
      </div>
    )
  const army = armyPick.length ? `the army’s ${named(armyPick)}` : 'the army’s pick'
  return (
    <div className="space-y-3">
      {held}
      {groups.map(({ group, now, heldBy }, index) => {
        const name = groupName(rule, group)
        // A pick once per battle made in an earlier round is spent: it still shows while it holds, but can't be made again.
        const spent = group.once && now.rounds.length > 0 && !now.thisRound.length
        // A giver's pick another unit holds in its window can't go to this one too, and a fallen giver gives nothing new.
        const elsewhere = heldBy.length > 0 && !now.thisRound.length
        const gone = Boolean(group.from && 'unit' in group.from && group.from.destroyed)
        const lasts = unitPickLasts(group.lasts)
        const line = [group.with === 'adds' ? `Adds to ${army}` : `Replaces ${army}`, lasts].filter(Boolean).join(' ')
        const notes = [
          group.copies ? copiedLine(group.copies) : null,
          elsewhere ? `${formatList(heldBy)} ${heldBy.length > 1 ? 'have' : 'has'} it ${windowWords(group.window)}` : null,
          gone ? `${group.from && 'unit' in group.from ? group.from.name : 'Its giver'} is destroyed` : null,
        ].filter(Boolean)
        return (
          <div key={`${name}:${group.holder}`}>
            <p className="mb-1.5 text-xs text-bone">
              {name}
              {group.rolled ? <span className="text-dim">, rolled</span> : null}
            </p>
            <fieldset aria-label={`${rule}: ${name}`} className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
              {group.options.map((label) => {
                const pressed = group.all ? now.current.length > 0 : now.current.includes(label)
                const option = choice.options.find((each) => each.label === label)
                return (
                  <Button
                    key={label}
                    variant="outline"
                    size="sm"
                    aria-pressed={pressed}
                    aria-label={option?.name ?? label}
                    disabled={!onPress || spent || elsewhere || gone}
                    className={cn(smallChip, 'gap-1.5')}
                    onClick={() => onPress?.(index, label)}
                  >
                    <span className={pressed ? undefined : 'text-bone'}>{short.get(label) ?? label}</span>
                  </Button>
                )
              })}
            </fieldset>
            {notes.map((note) => (
              <p key={note} className="mt-2 text-xs text-dim">
                {note}
              </p>
            ))}
            <p className="mt-2 text-xs text-dim">
              {line}
              {spent ? ` · Used ${now.rounds.map((round) => `R${round}`).join(' ')}` : ''}
            </p>
          </div>
        )
      })}
    </div>
  )
}

/**
 * A group as its heading names it: the unit's own, "Strategic Acumen, this unit only"; another unit's, "Master Tactician,
 * from Marneus Calgar"; a Stratagem's, "Adaptive Strategy, Stratagem".
 */
function groupName(rule: string, group: UnitPickGroup) {
  const source = group.source ?? rule
  if (!group.from) return `${source}, this unit only`
  return 'unit' in group.from ? `${source}, from ${group.from.name}` : `${source}, Stratagem`
}

/** What a pick copying another unit's says it copies, and from whom, or that nobody holds one to copy yet. */
const copiedLine = ({ ability, from }: { ability: string; from: string[] }) =>
  from.length ? `Copies ${ability} from ${formatList(from)}` : `Copies ${ability}: no unit holds one now`

/** The window a giver's pick another unit holds is spent for, as the line under it says it. */
function windowWords(window: PickWindow | undefined) {
  switch (window) {
    case 'phase':
      return 'this phase'
    case 'turn':
      return 'this turn'
    case 'battle':
      return 'for the battle'
    default:
      return 'this battle round'
  }
}
