import { type ComponentProps, type ReactNode, useId } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { attachedUnitName, joinedWith } from '../../../core/attachedUnits'
import type { Command } from '../../../core/battle'
import type { BattleView, MissionChoiceView } from '../../../core/battleView'
import type { MissionSelection } from '../../../core/missionSelections'
import { DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { MissionCardReference } from '../../components/MissionCardReference'
import { SearchableSelect } from '../../components/SearchableSelect'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { tint } from './battleTints'
import type { ReferenceCard } from './MissionCards'
import { missionUnitChoiceKey } from './missionUnitChoice'
import { UndoLatest } from './UndoLatest'

export type MissionChoiceProps = {
  view: BattleView
  choice: MissionChoiceView
  pending: boolean
  send: (command: Command) => void
  reference?: ReferenceCard
  onClose: () => void
}

type Props = MissionChoiceProps & {
  /** The answer as chosen so far, or null while it is not one the battle can record. */
  selection: MissionSelection | null
  /** What recording with nothing chosen says, where the card has such an answer. */
  noAction?: MissionSelection | null
  /** Whether the card asks only about a marker at the one centre, so passing answers that there is none. */
  centre?: boolean
  /** Whether a chosen unit has left the choice, which `onClear` puts right. */
  stale?: boolean
  onClear?: () => void
  children: ReactNode
}

export function MissionChoiceDialog({
  view,
  choice,
  pending,
  send,
  reference,
  onClose,
  selection,
  noAction = null,
  centre = false,
  stale = false,
  onClear,
  children,
}: Props) {
  const colours = tint(view.players.find((candidate) => candidate.id === choice.playerId)?.side ?? 0)
  const answer = selection ?? noAction
  const record = (chosen: MissionSelection) =>
    send({ kind: 'select-mission', playerId: choice.playerId, cardKey: choice.cardKey, occurrence: choice.occurrence, selection: chosen })
  return (
    <BattlePromptDialog
      open
      minimizedLabel={choice.cardName}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <BattleDialogContent minimizeDisabled={pending} className={colours.border}>
        <DialogHeader>
          <DialogTitle className={colours.text}>{choice.cardName} · choices</DialogTitle>
          <DialogDescription>
            {choice.kind === 'sensor-sweep' || choice.kind === 'surveil'
              ? 'Optional. Removes the chosen operation markers; scoring still asks you separately.'
              : 'Optional. Keeps the choice on the card for reference; scoring still asks you separately.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {stale ? (
            <div className="space-y-2">
              <p className="text-sm">A selected unit or roster changed. Choose again before saving.</p>
              <Button size="sm" variant="outline" disabled={pending} onClick={onClear}>
                Clear changed choices
              </Button>
            </div>
          ) : null}
          {reference ? (
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-sm text-dim hover:text-bone [&::-webkit-details-marker]:hidden">
                <DisclosureChevron />
                Read the mission card
              </summary>
              <div className="mt-3">
                <MissionCardReference card={reference} type="Mission" />
              </div>
            </details>
          ) : null}
          {children}
        </DialogBody>
        <DialogFooter>
          <UndoLatest undo={view} send={send} pending={pending} />
          <Button variant="outline" disabled={pending} onClick={() => (centre && noAction ? record(noAction) : onClose())}>
            {centre ? 'No marker' : 'Skip'}
          </Button>
          <Button disabled={pending || stale || !answer} onClick={() => answer && record(answer)}>
            {centre
              ? 'Record centre marker'
              : choice.kind === 'sensor-sweep'
                ? 'Record sweep'
                : !selection && noAction
                  ? 'Record no action'
                  : 'Record choice'}
          </Button>
        </DialogFooter>
      </BattleDialogContent>
    </BattlePromptDialog>
  )
}

type ChoiceButtonProps = Omit<ComponentProps<typeof Button>, 'className'> & { className?: string }

export function ChoiceButton({ className = 'min-h-8 py-1.5', ...props }: ChoiceButtonProps) {
  return (
    <Button
      variant="outline"
      className={cn(
        'h-auto whitespace-normal aria-pressed:border-parchment/70 aria-pressed:bg-parchment/10 aria-pressed:text-parchment',
        className,
      )}
      {...props}
    />
  )
}

type TableNameInputProps = {
  label: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
  className?: string
}

export function TableNameInput({ label, value, disabled, onChange, className }: TableNameInputProps) {
  const id = useId()
  return (
    <label htmlFor={id} className={cn('space-y-1 text-sm', className)}>
      {label}
      <Input
        id={id}
        aria-label={label}
        maxLength={80}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

/** Something the players name at the table, where the battle has no reference to choose it from. */
export const tableNamed = (typed: string) => {
  const name = typed.trim()
  return name ? { key: `manual-${name.toLocaleLowerCase()}`, name } : null
}

/** The choice's units as options, each led by its army's name unless only one army's can be chosen. */
export function missionUnitOptions({ view, choice }: Pick<MissionChoiceProps, 'view' | 'choice'>) {
  const guarding = choice.kind === 'guards'
  return choice.units.map((unit) => {
    const army = view.players.find((player) => player.id === unit.playerId)?.name ?? 'Army'
    const prefix = guarding && !view.settings.teamBattle ? '' : `${army} · `
    return {
      value: missionUnitChoiceKey(unit),
      label: `${prefix}${attachedUnitName(unit.name, unit.joined)}`,
      // Wrapped rather than cut short, as an army's name and a nickname can push the datasheet's off a phone's row.
      content: (
        <span className="min-w-0 [overflow-wrap:anywhere] whitespace-normal">
          {prefix}
          {unit.name}
          {unit.joined.length ? (
            <>
              {' '}
              <span className="text-dim">{joinedWith(unit.joined)}</span>
            </>
          ) : null}
        </span>
      ),
    }
  })
}

type MissionUnitSelectProps = {
  label: string
  options: ReturnType<typeof missionUnitOptions>
  value: string
  onChange: (value: string) => void
  disabled: boolean
}

export function MissionUnitSelect({ label, options, value, onChange, disabled }: MissionUnitSelectProps) {
  return (
    <SearchableSelect
      ariaLabel={label}
      groups={[{ label: 'Units', items: options }]}
      value={value}
      onValueChange={onChange}
      placeholder="Select a unit"
      emptyText="No unit left to choose."
      disabled={disabled}
      className="h-auto min-h-10 py-2 [&>svg]:shrink-0"
    />
  )
}
