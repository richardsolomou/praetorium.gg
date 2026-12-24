import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { CUSTOM_MODIFIER, type CustomUnit } from '../../../../core/customUnits'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { ModifiedMark } from '../../../components/DatasheetProfiles'
import { CountButton } from '../../../components/Stepper'
import { CUSTOM_POINTS_MAX, savedCustom, typedTotal } from '../customUnitPicks'
import { abilityEffects, AbilityGrants, BackTo, TAPPABLE } from './CustomStats'

/** What the stored schema takes (`customAbilitySchema`, `customUnitSchema`). */
export const CUSTOM_ABILITY_NAME_MAX_LENGTH = 60
export const CUSTOM_ABILITY_DESCRIPTION_MAX_LENGTH = 300
export const CUSTOM_ABILITIES_MAX = 5
const POINTS_STEP = 5

/** The mark of a unit customised for narrative play, set as the card sets the role a datasheet plays. */
export const CUSTOM_TAG = 'inline-block rounded-sm border border-custom/60 px-1.5 text-xs leading-5 font-medium text-custom'
export function CustomTag({ className = '' }: { className?: string }) {
  return <span className={`${CUSTOM_TAG} ${className}`}>Custom</span>
}

/**
 * Customise mode, a state of the open pane apart from the unit's customisation: on for the unit whose menu turned it on,
 * off once the player presses Done, opens another unit or closes the pane, so a customised unit opens again as its readers
 * see it. `openKey` is the key of the unit the pane shows, if any; `takenIn` counts the takes-in that number the units
 * afresh (`usePicks`), after which the same key may name another unit, so one ends the mode too.
 */
export function useCustomiseMode(openKey: number | undefined, takenIn = 0) {
  const [mode, setMode] = useState<{ key: number; takenIn: number } | null>(null)
  const on = mode !== null && mode.key === openKey && mode.takenIn === takenIn
  if (mode !== null && !on) setMode(null)
  const start = useCallback((key: number) => setMode({ key, takenIn }), [takenIn])
  const done = useCallback(() => setMode(null), [])
  return { customising: on, start, done }
}

/** Done, in the pane's header, takes away the button that held focus, so focus moves to the pane's title. */
export function focusAfterCustomising(done: Element) {
  done.closest('[data-pane]')?.querySelector<HTMLElement>('[data-pane-title]')?.focus({ preventScroll: true })
}

const withPoints = (custom: CustomUnit, points: number): CustomUnit => {
  const { points: _previous, ...rest } = custom
  return points ? { ...rest, points } : rest
}

/**
 * The unit's points in the pane's header. While customising, they are a figure to tap, as the statline's are: it opens a
 * stepper that moves the total by 5 and takes a typed total, and the customisation keeps the difference from `printed`,
 * so a later change of models or wargear keeps its share. Outside the mode, points a customisation changes are marked as
 * a changed figure is, naming it in their tooltip.
 */
export function UnitPoints({
  points,
  printed,
  custom,
  onChange,
  settled = true,
}: {
  /** What the unit costs, as priced. */
  points: number
  /**
   * What it costs without its customisation's points, as priced (`printedPoints`). Absent where that isn't known, as for a
   * unit nothing prices or a price saved by an earlier release, so its points read plainly and take no total.
   */
  printed?: number
  custom?: CustomUnit
  /** Given while customise mode is on and the list's price is its own, not an earlier one kept when pricing failed. */
  onChange?: (custom: CustomUnit) => void
  /**
   * Whether the list's latest edit is priced. Until it is, `printed` can be from before a change of models or wargear, so
   * the stepper doesn't open; once open, its own steps reprice nothing it reads.
   */
  settled?: boolean
}) {
  if (onChange && printed !== undefined) return <PointsControl printed={printed} custom={custom} onChange={onChange} settled={settled} />
  return (
    <span className={`${POINTS_FIGURE} text-bone`}>
      {/* Marked from the price itself, so a step whose price hasn't come back reads as the price it still shows. */}
      {printed !== undefined && points !== printed ? (
        <ModifiedMark name="Points" value={String(points)} from={String(printed)} sources={[CUSTOM_MODIFIER]} />
      ) : (
        points
      )}
      <span className="sr-only"> pts</span>
    </span>
  )
}

const POINTS_FIGURE = 'figure ml-auto pl-3 text-2xl leading-none'

/**
 * The points as a control, drawn only while they take a total, so whether its stepper is open never outlasts that: one
 * left open when a failed price takes the control away can't reopen by itself on a price from before another edit.
 */
function PointsControl({
  printed,
  custom,
  onChange,
  settled,
}: {
  printed: number
  custom?: CustomUnit
  onChange: (custom: CustomUnit) => void
  settled: boolean
}) {
  const [open, setOpen] = useState(false)
  const changed = Boolean(custom?.points)
  // From the customisation itself, so a step shows at once rather than once the list is priced again.
  const total = Math.max(0, printed + (custom?.points ?? 0))
  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next && !open ? settled : next)}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Change points, ${total}${changed ? `, was ${printed}` : ''}`}
            // Until the latest edit is priced, a press opens nothing, and says so.
            aria-disabled={settled ? undefined : true}
            aria-busy={settled ? undefined : true}
            className={`${POINTS_FIGURE} -my-1 -mr-1 inline-flex flex-col items-end rounded-sm py-1 pr-1 outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary aria-busy:cursor-wait aria-expanded:bg-raised ${changed ? 'bg-custom/10 text-custom' : 'text-bone'}`}
          />
        }
      >
        <span className={TAPPABLE}>{total}</span>
        {/* Under the total rather than beside it, so a four-digit total keeps its room on a phone. */}
        {changed ? <span className="mt-1 font-sans text-xs leading-none font-normal text-faint">was {printed}</span> : null}
      </PopoverTrigger>
      <PopoverContent align="end" side="bottom" className="w-auto p-2.5 text-bone">
        <PopoverTitle className="sr-only">Change points</PopoverTitle>
        <PointsStepper total={total} printed={printed} onChange={(next) => onChange(withPoints(custom ?? {}, next - printed))} />
        {changed ? (
          <BackTo
            printed={String(printed)}
            onClick={() => {
              onChange(withPoints(custom ?? {}, 0))
              setOpen(false)
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

/**
 * A total typed as any whole number the stored list takes, with minus and plus moving it by 5, as `ModelCounter` types a
 * count. A typed total saves as it becomes one; an entry that is no total the list takes, such as nothing yet, a minus
 * sign or more than 1000 from `printed`, keeps the total from before typing, and leaving the field shows it.
 */
function PointsStepper({ total, printed, onChange }: { total: number; printed: number; onChange: (total: number) => void }) {
  const [draft, setDraft] = useState(String(total))
  const focused = useRef(false)
  const before = useRef(total)
  useEffect(() => {
    if (!focused.current) setDraft(String(total))
  }, [total])
  const least = Math.max(0, printed - CUSTOM_POINTS_MAX)
  const most = printed + CUSTOM_POINTS_MAX
  const step = (by: number) => {
    const next = Math.max(least, Math.min(most, total + by))
    setDraft(String(next))
    before.current = next
    onChange(next)
  }
  return (
    <span className="grid shrink-0 grid-cols-[1.5rem_4rem_1.5rem] items-center gap-1">
      <CountButton label="Fewer points" decrease repeat onClick={total > least ? () => step(-POINTS_STEP) : undefined} />
      <input
        type="number"
        inputMode="numeric"
        min={least}
        max={most}
        step={1}
        aria-label="Points"
        value={draft}
        onFocus={() => {
          focused.current = true
          before.current = total
        }}
        onChange={(event) => {
          setDraft(event.target.value)
          // Each total on the way saves, so an entry that ends as none, such as 2.5, puts back the total from before typing
          // rather than leaving the last one it passed through.
          const next = typedTotal(event.target.value, printed) ?? before.current
          if (next !== total) onChange(next)
        }}
        onBlur={() => {
          focused.current = false
          setDraft(String(total))
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className="readout h-6 w-16 min-w-0 rounded-sm border border-runner bg-transparent px-1 text-center text-sm outline-none [appearance:textfield] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <CountButton label="More points" repeat onClick={total < most ? () => step(POINTS_STEP) : undefined} />
    </span>
  )
}

type Ability = NonNullable<CustomUnit['abilities']>[number]

/**
 * The abilities a player wrote, among the unit's own in its Abilities section: `cards` to list after them, and while
 * customising (`onChange`) `action`, the Add ability button for the section's heading. Outside the mode each named one
 * reads as text, marked as customised. In it each folds to a card of its name, words and simulator effects, whose Edit
 * opens it as a form until Close; a new one opens as a form, the focus in its name. Removing one moves the focus to the
 * next, else the one before, else Add ability.
 */
export function useWrittenAbilities(written: { custom: CustomUnit; onChange?: (custom: CustomUnit) => void } | undefined): {
  action: ReactNode
  cards: ReactNode[]
} {
  const id = useId()
  // Where focus goes once the list has as many abilities as the press made: the change reaches here a render or more after
  // the press, with the list's picks, and until then the field named can be the one going.
  const focus = useRef<{ id: string; count: number } | null>(null)
  // The abilities open as a form, by position; the others read as cards, each with Edit.
  const [editing, setEditing] = useState<ReadonlySet<number>>(() => new Set())
  const abilities = written?.custom.abilities ?? []
  // Every ability folds again once the mode ends, so the next time it starts they read as cards.
  if (!written?.onChange && editing.size) setEditing(new Set())
  useEffect(() => {
    if (focus.current === null || focus.current.count !== abilities.length) return
    const target = document.getElementById(focus.current.id)
    if (!target) return
    target.focus()
    focus.current = null
  })
  if (!written) return { action: null, cards: [] }
  const { custom, onChange } = written
  const nameId = (position: number) => `${id}-ability-${position}`
  const addId = `${id}-add`
  const withAbilities = (next: Ability[]) => {
    const { abilities: _previous, ...rest } = custom
    return next.length ? { ...rest, abilities: next } : rest
  }
  const set = (position: number, ability: Ability) =>
    onChange?.(withAbilities(abilities.map((each, at) => (at === position ? ability : each))))
  if (!onChange) {
    const named = savedCustom(custom)?.abilities ?? []
    return {
      action: null,
      cards: named.map((ability, position) => (
        // oxlint-disable-next-line react/no-array-index-key -- The player names abilities freely, so two can share a name.
        <article key={position} data-written-ability className="ph-no-capture relative border-b border-edge bleed-px-2 py-2.5">
          <h3 className="text-xs text-custom">{ability.name}</h3>
          {ability.description ? <p className="mt-2 font-rules text-sm whitespace-pre-line text-dim">{ability.description}</p> : null}
        </article>
      )),
    }
  }
  const editId = (position: number) => `${id}-edit-${position}`
  const toggle = (position: number, open: boolean) => {
    setEditing((before) => {
      const next = new Set(before)
      if (open) next.add(position)
      else next.delete(position)
      return next
    })
    focus.current = { id: open ? nameId(position) : editId(position), count: abilities.length }
  }
  return {
    action:
      abilities.length < CUSTOM_ABILITIES_MAX ? (
        <Button
          id={addId}
          variant="outline"
          size="xs"
          onClick={() => {
            onChange(withAbilities([...abilities, { name: '', description: '' }]))
            setEditing((before) => new Set(before).add(abilities.length))
            focus.current = { id: nameId(abilities.length), count: abilities.length + 1 }
          }}
        >
          <Plus aria-hidden /> Add ability
        </Button>
      ) : null,
    cards: abilities.map((ability, position) => {
      const name = ability.name.trim()
      if (!editing.has(position)) {
        const effects = abilityEffects(ability)
        return (
          // oxlint-disable-next-line react/no-array-index-key -- Abilities never reorder, and each field is controlled.
          <article key={position} data-written-ability className={`${ABILITY_CARD} ph-no-capture`}>
            <div className="flex items-start justify-between gap-2">
              <h3 className={`min-w-0 pt-0.5 text-xs wrap-anywhere ${name ? 'text-custom' : 'text-faint'}`}>{name || 'Unnamed ability'}</h3>
              <Button
                id={editId(position)}
                variant="ghost"
                size="xs"
                aria-label={`Edit ${name || 'ability'}`}
                className="-mt-0.5 -mr-1.5 text-dim"
                onClick={() => toggle(position, true)}
              >
                Edit
              </Button>
            </div>
            {ability.description ? <p className="mt-1.5 font-rules text-sm whitespace-pre-line text-dim">{ability.description}</p> : null}
            {effects.length ? (
              <ul aria-label="In the simulator" className="mt-2 flex flex-wrap gap-1.5">
                {effects.map((effect) => (
                  <li key={effect} className="rounded-md border border-custom/60 bg-custom/10 px-2 py-0.5 text-xs text-custom">
                    {effect}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        )
      }
      return (
        // oxlint-disable-next-line react/no-array-index-key -- Abilities never reorder, and each field is controlled.
        <article key={position} data-written-ability className={`${ABILITY_CARD} space-y-1.5`}>
          <div className="flex items-end gap-1.5">
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor={nameId(position)}>Ability name</Label>
              <Input
                id={nameId(position)}
                value={ability.name}
                maxLength={CUSTOM_ABILITY_NAME_MAX_LENGTH}
                autoComplete="off"
                onChange={(event) => set(position, { ...ability, name: event.target.value })}
              />
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${name || 'ability'}`}
              className="mb-0.5 text-faint hover:text-bone"
              onClick={() => {
                onChange(withAbilities(abilities.filter((_, at) => at !== position)))
                // The ones after it move up a place, and their being open with them.
                setEditing((before) => new Set([...before].flatMap((at) => (at < position ? [at] : at > position ? [at - 1] : []))))
                // The one taking the focus, by where it was and where it moves to: its name where open, else its Edit.
                const at = (was: number, now: number) => (editing.has(was) ? nameId(now) : editId(now))
                focus.current = {
                  id: abilities.length > position + 1 ? at(position + 1, position) : position > 0 ? at(position - 1, position - 1) : addId,
                  count: abilities.length - 1,
                }
              }}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
          <Textarea
            aria-label={`What ${name || 'the ability'} does`}
            value={ability.description}
            maxLength={CUSTOM_ABILITY_DESCRIPTION_MAX_LENGTH}
            rows={2}
            placeholder="What it does at the table"
            onChange={(event) => set(position, { ...ability, description: event.target.value })}
          />
          <AbilityGrants ability={ability} onChange={(next) => set(position, next)} />
          <div className="flex justify-end">
            <Button variant="outline" size="xs" aria-label={`Close ${name || 'ability'}`} onClick={() => toggle(position, false)}>
              Close
            </Button>
          </div>
        </article>
      )
    }),
  }
}

/** A written ability while customising: a row as the unit's own abilities are, with the Custom Gold edge the pane has in the mode. */
const ABILITY_CARD = 'relative border-b border-l-2 border-edge border-l-custom bleed-px-2 py-2.5'

/** Asks before putting a unit back as its datasheet prints it, from wherever the player chose to. */
export function RemoveCustomisation({ open, onClose, onConfirm }: { open: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      open={open}
      title="Remove this unit’s customisation?"
      description="Its stats and points go back to its datasheet’s, the abilities you wrote go, those you took away come back, and it plays as its datasheet prints it."
      cancel="Keep customisation"
      confirm="Remove customisation"
      destructive
      onClose={onClose}
      onConfirm={onConfirm}
    />
  )
}
