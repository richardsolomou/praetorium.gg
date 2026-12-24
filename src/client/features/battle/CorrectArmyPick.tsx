import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { armyChoiceFix, type ChoiceFix, choicePickMoments, type PickMoment } from '../../../core/armyChoiceFix'
import {
  armyChoiceStanding,
  armyChoiceUsesOf,
  type ChoiceBlock,
  choiceBlockMessage,
  type ChoiceClock,
  choiceLimitOf,
  inChoiceWindow,
  inPart,
  partSelection,
} from '../../../core/armyChoiceLimits'
import type { ChoiceBattle } from '../../../core/armyChoicePress'
import type { ArmyChoiceUse } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { type BattleChoice, type ChoicePart, type ChoiceSelection, battleChipLabels, savedBattleChoice } from '../../../core/battleChoices'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { pressedClass } from '../../components/pressedClass'
import type { Army } from '../../sides'
import type { SendPick } from './ArmyPickRow'

/** Why an option can't be the fix, as a screen reader hears it; the chip itself only dims. */
const BLOCKED: Record<ChoiceBlock, string> = {
  spent: 'already used this battle',
  locked: 'locked',
  active: 'already used that round',
  'always-active': 'always active',
  'at-once': 'too many picked at once',
}

const ADD = 'add'

/**
 * What a later step of a correction relies on: the army's picks and list, and the moment. The other seat writing
 * anything else first leaves these as they were, so the step is sent again (`holds`); a write that changes them stops it.
 */
const pickStanding = (army: Army) => (view: BattleView) => {
  const player = view.players.find(({ id }) => id === army.playerId)
  const turn = view.players.find(({ isActive }) => isActive)?.id
  return JSON.stringify([view.status, view.round, view.phase, turn, player?.rosterSeq, player?.roster?.id, player?.choiceUses])
}
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
const timedOrder = (clock: ChoiceClock, { round, phase, turn }: ArmyChoiceUse) =>
  phase !== undefined && typeof turn === 'string' ? clock.order({ round, phase, turn }) : undefined

/** The options of one part of a pick made of parts, as Code Chivalric's Deed, or every option of the rule. */
const ofPart = (part: ChoicePart | undefined) => (option: string) => !part || inPart(part, option)

/**
 * Whether the army has a pick of `choice`, or of one `part` of it, a press can't put right, or an earlier moment to add a
 * forgotten one at: a rule that spends its options, holds a pick for the battle or builds up. A rule that repeats freely
 * is put right by pressing.
 */
export function armyPickCorrectable(army: Army, choice: BattleChoice, battle: ChoiceBattle, clock: ChoiceClock, part?: ChoicePart) {
  const limits = army.roster?.built?.choiceLimits
  const whole = choiceLimitOf(limits, choice.rule.name)?.selection
  if (!whole) return false
  const selection = part ? partSelection(whole, part) : whole
  if (selection.repeat === 'free' && !selection.stacks && selection.lasts !== 'battle' && selection.lasts !== 'until-completed')
    return false
  const uses = armyChoiceUsesOf(army.choiceUses, choice.rule.name).filter((use) => ofPart(part)(use.option))
  return (
    uses.length > 0 ||
    addMoments(army, choice, selection, choicePickMoments(choice, limits, battle, army.playerId, clock), clock, part).length > 0
  )
}

/**
 * The earlier moments a forgotten pick, of one `part` where named, could be added at: none while a pick holds so no other
 * may be made, as the authority reads it (`armyChoiceStanding`), and only moments whose pick window has no pick yet where
 * the rule takes one at a time, so a Hyper-adaptation already picked offers nothing to add. A part holds on its own, so a
 * forgotten Quality is added while the Deed stands. A moment where the authority would refuse every option is no place to
 * add one either, as round 1 once a Hyper-adaptation was first recorded in round 2: its pick there would come before the
 * one that holds.
 */
function addMoments(
  army: Army,
  choice: BattleChoice,
  selection: ChoiceSelection,
  moments: readonly PickMoment[],
  clock: ChoiceClock,
  part?: ChoicePart,
) {
  const rule = choice.rule.name
  const labels = choice.options.map(({ label }) => label)
  const limits = army.roster?.built?.choiceLimits
  const standing = armyChoiceStanding(limits, rule, army.choiceUses, clock, labels)
  const held = part ? standing.parts?.find((each) => each.part.name === part.name)?.locked : standing.locked
  if (!selection.stacks && held) return []
  const uses = armyChoiceUsesOf(army.choiceUses, rule).filter((use) => ofPart(part)(use.option))
  const several = selection.stacks || selection.choose > 1 || selection.roll !== undefined
  const now = clock.order(clock.now)
  const hows = selection.roll ? [false, true] : [undefined]
  // Only the part's own options can be added to it.
  const addable = (at: PickMoment['moment']) =>
    labels
      .filter(ofPart(part))
      .some((option) =>
        hows.some(
          (rolled) =>
            armyChoiceFix(limits, choice, army.choiceUses, clock, { kind: 'add', option, at, ...(rolled === undefined ? {} : { rolled }) })
              .blocked === undefined,
        ),
      )
  return moments.filter(
    ({ moment }) => clock.order(moment) < now && (several || !uses.some(inChoiceWindow(selection, clock, moment))) && addable(moment),
  )
}

/**
 * **Correct** for an army pick whose list froze its limits: asks first, as it rewrites the record both players read,
 * then changes a recorded pick to another option or the other way it was picked, takes it back, moves it to the moment
 * it was really picked, or adds one never recorded. Reachable for a spent or locked pick, as only a mistake gets here.
 */
export function CorrectArmyPick({
  army,
  choice,
  battle,
  clock,
  onSend,
  className,
  part,
  disabled = false,
}: {
  army: Army
  choice: BattleChoice
  battle: ChoiceBattle
  clock: ChoiceClock
  onSend: SendPick
  className?: string
  /** The one part of a pick made of parts it corrects, as Code Chivalric's Deed. */
  part?: ChoicePart
  /** While a command is on its way: shown in place, not pressable. */
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const limits = army.roster?.built?.choiceLimits
  // A Gift carried into a round beside Final Ingredient's is no pick of its own: the round that picked it is the one to correct.
  const uses = armyChoiceUsesOf(army.choiceUses, choice.rule.name).filter((use) => !use.carried && ofPart(part)(use.option))
  const moments = choicePickMoments(choice, limits, battle, army.playerId, clock)
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className={cn('h-8 px-2 text-xs text-dim underline underline-offset-2', className)}
        aria-label={part ? `Correct ${choice.rule.name}’s ${part.name}` : undefined}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        Correct
      </Button>
      {open ? (
        <CorrectDialog
          army={army}
          choice={choice}
          clock={clock}
          uses={uses}
          moments={moments}
          onSend={onSend}
          onClose={() => setOpen(false)}
          part={part}
        />
      ) : null}
    </>
  )
}

function CorrectDialog({
  army,
  choice,
  clock,
  uses,
  moments,
  onSend,
  onClose,
  part,
}: {
  army: Army
  choice: BattleChoice
  clock: ChoiceClock
  uses: readonly ArmyChoiceUse[]
  moments: readonly PickMoment[]
  onSend: SendPick
  onClose: () => void
  part?: ChoicePart
}) {
  const rule = choice.rule.name
  const limits = army.roster?.built?.choiceLimits
  const whole = choiceLimitOf(limits, rule)!.selection!
  // One part is corrected as a rule of its own: its options, and its own choose or roll.
  const selection = part ? partSelection(whole, part) : whole
  const labels = choice.options.map(({ label }) => label).filter(ofPart(part))
  const short = battleChipLabels(rule, choice.options)
  const labelOf = (option: string) => savedBattleChoice(choice, [option])[0]!
  const shortOf = (option: string) => short.get(labelOf(option)) ?? option
  // A late pick names an earlier moment; a move may also name the one now.
  const earlier = addMoments(army, choice, selection, moments, clock, part)
  // Where the rule picks once a round, the round names the moment; where it picks at several, the turn and phase do too.
  const roundly = new Set(moments.map(({ moment }) => moment.round)).size === moments.length
  const momentName = ({ moment, own }: PickMoment) =>
    roundly ? `Round ${moment.round}` : `Round ${moment.round}, ${own ? 'your' : 'their'} ${moment.phase} phase`
  // A correction names its pick by round and option, which the battle reads as the latest of them, so an earlier pick of
  // the same option that round, as a Contract completed and picked again, isn't offered.
  const picks = uses.filter(
    (use, index) => !uses.slice(index + 1).some((later) => later.round === use.round && labelOf(later.option) === labelOf(use.option)),
  )
  // The option names a pick; its round only where two picks share the option.
  const useName = (use: ArmyChoiceUse) =>
    picks.some((each) => each !== use && labelOf(each.option) === labelOf(use.option))
      ? `${shortOf(use.option)} · R${use.round}`
      : shortOf(use.option)

  // The pick to correct: the only one there is, else the player's choice; or a forgotten one to add.
  const [target, setTarget] = useState<number | typeof ADD | null>(picks.length === 1 ? 0 : picks.length ? null : ADD)
  const use = typeof target === 'number' ? picks[target] : undefined
  const [option, setOption] = useState<string | null | undefined>(undefined)
  const [rolled, setRolled] = useState<boolean | undefined>(undefined)
  const [when, setWhen] = useState<number | undefined>(undefined)
  // A pick marked completed by mistake is put back as not completed, on its own.
  const [reopen, setReopen] = useState(false)
  const reopening = (next: boolean) => {
    setReopen(next)
    setOption(undefined)
    setRolled(undefined)
    setWhen(undefined)
  }
  const pick = (next: number | typeof ADD) => {
    setTarget(next)
    reopening(false)
  }
  const current = use ? labelOf(use.option) : undefined
  const recorded = use ? timedOrder(clock, use) : undefined
  // A pick the player never said was rolled or chosen shows neither until they say.
  const how = rolled ?? (use ? use.rolled : false)
  const at = when === undefined || when === recorded ? undefined : moments.find(({ moment }) => clock.order(moment) === when)?.moment
  const withHow = selection.roll && how !== undefined ? { rolled: how } : {}

  const changes = (chosen: string | null | undefined) =>
    (chosen !== undefined && chosen !== current) || (selection.roll !== undefined && rolled !== undefined && rolled !== use?.rolled)
  const fixOf = (chosen: string | null | undefined): ChoiceFix | null => {
    if (target === ADD) return chosen && at ? { kind: 'add', option: chosen, at, ...withHow } : null
    if (!use) return null
    if (reopen) return { kind: 'reopen', use }
    if (chosen === null) return { kind: 'take-back', use }
    if (changes(chosen)) return { kind: 'change', use, option: chosen ?? current!, ...withHow }
    return at ? { kind: 'move', use, to: at } : null
  }
  const fixed = (chosen: string | null | undefined) => {
    const fix = fixOf(chosen)
    return fix ? armyChoiceFix(limits, choice, army.choiceUses, clock, fix) : null
  }
  const result = fixed(option)
  const reopenBlocked =
    use?.completed !== undefined ? armyChoiceFix(limits, choice, army.choiceUses, clock, { kind: 'reopen', use }).blocked : undefined
  // A move is one change on its own: offered while the option and how it was picked stand as recorded, wherever another
  // moment is open to it, a pick recorded later than its only moment too.
  const moving = use !== undefined && !changes(option) && moments.some(({ moment }) => clock.order(moment) !== recorded)
  const whenChoices = target === ADD ? earlier : moving && !reopen ? moments : []
  const swappedWith = result?.swapped

  const toggle = (active: boolean, label: string, onClick: () => void, { note = '', reason = '' } = {}) => (
    <Button
      key={label}
      variant="outline"
      size="sm"
      aria-pressed={active}
      aria-label={[label, note.toLowerCase(), reason].filter(Boolean).join(', ')}
      disabled={Boolean(reason)}
      className={cn(pressedClass, 'gap-1.5', note === 'Current' && !active && 'border-dashed text-faint')}
      onClick={onClick}
    >
      {label}
      {note ? <span className="text-[0.6875rem] opacity-75">{note}</span> : null}
    </Button>
  )
  // One group reads on its own, as the mock-up's; beside another, each says what it sets.
  const choosing = picks.length > 1 || (picks.length > 0 && earlier.length > 0)
  const captioned = choosing || Boolean(selection.roll) || whenChoices.length > 0 || use?.completed !== undefined
  const group = (label: string, caption: string, children: ReactNode) => (
    <div className="flex flex-col gap-1.5">
      {captioned ? (
        <p aria-hidden className="text-xs text-dim">
          {caption}
        </p>
      ) : null}
      <fieldset aria-label={label} className="m-0 flex min-w-0 flex-wrap gap-1.5 border-0 p-0">
        {children}
      </fieldset>
    </div>
  )

  return (
    <ConfirmDialog
      title={part ? `Correct ${rule}’s ${part.name}?` : `Correct ${rule}?`}
      description="Only for a pick recorded by mistake. The battle log shows the change."
      cancel="Cancel"
      confirm="Correct"
      disabled={!result || result.blocked !== undefined}
      onClose={onClose}
      onConfirm={() => {
        // In order: a swap takes one pick back before the other can take its option. Each later step goes only while the
        // army's picks, list and moment read as the step ahead of it left them, and says what was saved if it doesn't land.
        const sends = result?.sends ?? []
        // Once the other round's pick is taken back, this option is no longer spent, so correcting again is a plain change
        // and never restores that round. Its pick comes back as the swap's last step would have sent it: through "Add a
        // forgotten pick" for an earlier moment, or a press in the row where that moment is now, which Add never offers.
        const late = sends.at(-1)?.missed !== undefined
        const notes =
          swappedWith && use
            ? (() => {
                const restore = late
                  ? `add round ${swappedWith.round}'s ${shortOf(use.option)} with Add a forgotten pick`
                  : `press ${shortOf(use.option)} in the row`
                return [
                  `round ${swappedWith.round}'s ${shortOf(swappedWith.option)} was taken back, but round ${use.round} still reads ${shortOf(use.option)}. To finish, correct round ${use.round} to ${shortOf(option ?? use.option)} again, then ${restore}`,
                  `round ${use.round} now reads ${shortOf(option ?? use.option)}, but round ${swappedWith.round} doesn't read ${shortOf(use.option)} yet. To finish, ${restore}`,
                ]
              })()
            : reopen && use
              ? // Not completed's re-add lands the pick again as it was: where it didn't, it comes back as that step would
                // have sent it, as the swap's last step does.
                [
                  `round ${use.round}'s ${shortOf(use.option)} was taken back, but not recorded again yet. To finish, ${
                    late
                      ? `add round ${use.round}'s ${shortOf(use.option)} with Add a forgotten pick`
                      : `press ${shortOf(use.option)} in the row`
                  }`,
                ]
              : []
        sends.forEach((send, index) => {
          const saved = index > 0 ? notes[index - 1] : undefined
          onSend(
            send,
            index > 0
              ? {
                  holds: pickStanding(army),
                  ...(saved ? { failed: `Only part of that correction was saved: ${saved}.` } : {}),
                }
              : undefined,
          )
        })
        onClose()
      }}
    >
      <div className="flex flex-col gap-3">
        {choosing
          ? group('Pick to correct', 'Pick', [
              ...picks.map((each, index) => toggle(target === index, useName(each), () => pick(index))),
              ...(earlier.length ? [toggle(target === ADD, 'Add a forgotten pick', () => pick(ADD))] : []),
            ])
          : null}
        {use?.completed !== undefined
          ? group(`Whether ${shortOf(use.option)} was completed`, 'Completed', [
              toggle(!reopen, `Completed R${use.completed}`, () => reopening(false), { note: 'Current' }),
              toggle(reopen, 'Not completed', () => reopening(true), {
                reason: reopenBlocked ? BLOCKED[reopenBlocked] : '',
              }),
            ])
          : null}
        {selection.roll && target !== null && !reopen
          ? group(`How ${rule} was picked`, 'Picked by', [
              toggle(how === false, 'Chosen', () => setRolled(false)),
              toggle(how === true, 'Rolled', () => setRolled(true)),
            ])
          : null}
        {target !== null && !reopen
          ? group(`What ${rule} should be`, 'Should be', [
              ...labels.map((label) => {
                const blocked = label === current ? undefined : fixed(label)?.blocked
                return toggle(
                  option === label || (option === undefined && label === current),
                  short.get(label) ?? label,
                  () => setOption(label),
                  { note: label === current ? 'Current' : '', reason: blocked ? BLOCKED[blocked] : '' },
                )
              }),
              ...(use ? [toggle(option === null, 'Not picked', () => setOption(null))] : []),
            ])
          : null}
        {whenChoices.length
          ? group(
              target === ADD ? 'When it was picked' : 'When it was really picked',
              'When',
              whenChoices.map((each) => {
                const order = clock.order(each.moment)
                const blocked =
                  target !== ADD && use && order !== recorded
                    ? armyChoiceFix(limits, choice, army.choiceUses, clock, { kind: 'move', use, to: each.moment }).blocked
                    : undefined
                return toggle(when === order || (when === undefined && order === recorded), momentName(each), () => setWhen(order), {
                  note: order === recorded ? 'Current' : '',
                  reason: blocked ? BLOCKED[blocked] : '',
                })
              }),
            )
          : null}
        {/* A change the chips can't show the reason for, as setting a pick rolled where the moment's picks are chosen. */}
        {result?.blocked && (option === undefined || option === current) ? (
          <p className="text-xs text-dim">
            {sentence(choiceBlockMessage(result.blocked, rule, shortOf(use?.option ?? option ?? ''), selection))}
          </p>
        ) : null}
        {swappedWith && current && option ? (
          <p className="text-xs text-dim">
            {short.get(current) ?? current} moves to round {swappedWith.round}, where {short.get(option) ?? option} was.
          </p>
        ) : null}
      </div>
    </ConfirmDialog>
  )
}
