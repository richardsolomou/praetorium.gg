import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { toggled } from '../../../../core/collections'
import { CUSTOM_MODIFIER, type CustomUnit } from '../../../../core/customUnits'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { ModifiedMark } from '../../../components/DatasheetProfiles'
import { CountButton } from '../../../components/Stepper'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../../components/Popover'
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
 * A state of the open pane rather than the unit's customisation, so a customised unit opens again as its readers see it;
 * `takenIn` counts the takes-in that number the units afresh, after which `openKey` may name another unit.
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

/** The customisation keeps the difference from `printed`, so a later change of models or wargear keeps its share. */
export function UnitPoints({
  points,
  printed,
  over = null,
  custom,
  onChange,
  settled = true,
}: {
  points: number
  /** Points beyond the list's room, for a unit not added yet, marked on the price alone as the picker marks it. */
  over?: number | null
  /**
   * Its cost without the customisation's points (`printedPoints`), absent for a unit nothing prices or a price saved by
   * an earlier release, whose points then read plainly.
   */
  printed?: number
  custom?: CustomUnit
  /** Given while customise mode is on and the list's price is its own, not an earlier one kept when pricing failed. */
  onChange?: (custom: CustomUnit) => void
  /**
   * Until the list's latest edit is priced `printed` can be from before a change of models or wargear, so the stepper
   * doesn't open; its own steps reprice nothing it reads.
   */
  settled?: boolean
}) {
  if (onChange && printed !== undefined) return <PointsControl printed={printed} custom={custom} onChange={onChange} settled={settled} />
  return (
    <span className={`${POINTS_FIGURE} ${over === null ? 'text-bone' : 'text-discarded'}`}>
      {/* Marked from the price itself, so a step whose price hasn't come back reads as the price it still shows. */}
      {printed !== undefined && points !== printed ? (
        <ModifiedMark name="Points" value={String(points)} from={String(printed)} sources={[CUSTOM_MODIFIER]} />
      ) : (
        points
      )}
      <span className="sr-only"> pts</span>
      {over === null ? null : <span className="sr-only">, {over} pts over the limit</span>}
    </span>
  )
}

const POINTS_FIGURE = 'figure ml-auto pl-3 text-2xl leading-none'

/**
 * Drawn only while the points take a total, so a stepper left open when a failed price takes it away can't reopen on a
 * price from before another edit.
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
 * A typed total saves as it becomes one, while an entry the list doesn't take keeps the total from before typing, and
 * leaving the field shows it.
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
          // Each total on the way saves, so an entry that ends as none, such as 2.5, puts back the total from before typing.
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
 * `action` is the Add ability button for the section's heading, given while customising (`onChange`), when removing an
 * ability moves the focus to the next, else the one before, else Add ability.
 */
export function useWrittenAbilities(written: { custom: CustomUnit; onChange?: (custom: CustomUnit) => void } | undefined): {
  action: ReactNode
  cards: ReactNode[]
} {
  const id = useId()
  // The change arrives a render or more after the press, and until then the field named can be the one going, so focus
  // waits for the count of abilities the press made.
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
    setEditing((before) => toggled(before, position, open))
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
