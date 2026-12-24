import { Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import type { CustomUnit } from '../../../../core/customUnits'
import { HoverTooltip } from '../../../components/HoverTooltip'
import { CountButton } from '../../../components/Stepper'
import { signedLabel } from '../../../text'
import { CUSTOM_POINTS_MAX, typedPoints } from '../customUnitPicks'
import { AbilityGrants } from './CustomStats'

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
 * Points typed as any whole number the stored list takes, with minus and plus moving them by 5, as `ModelCounter` types a
 * count. A typed number saves as it becomes one; an entry that is no number the list takes, such as a lone minus sign or
 * 1001, keeps the points from before typing, and leaving the field shows them.
 */
function CustomPoints({ points, onChange }: { points: number; onChange: (points: number) => void }) {
  const [draft, setDraft] = useState(String(points))
  const focused = useRef(false)
  const before = useRef(points)
  useEffect(() => {
    if (!focused.current) setDraft(String(points))
  }, [points])
  const step = (by: number) => {
    const next = Math.max(-CUSTOM_POINTS_MAX, Math.min(CUSTOM_POINTS_MAX, points + by))
    setDraft(String(next))
    before.current = next
    onChange(next)
  }
  return (
    <span className="grid shrink-0 grid-cols-[1.5rem_4rem_1.5rem] items-center gap-1">
      <CountButton label="Fewer points" decrease repeat onClick={points > -CUSTOM_POINTS_MAX ? () => step(-POINTS_STEP) : undefined} />
      {/* No numeric keypad: the phone's number keyboard then has the minus sign that takes points away. */}
      <input
        type="number"
        min={-CUSTOM_POINTS_MAX}
        max={CUSTOM_POINTS_MAX}
        step={1}
        aria-label="Points added or taken away"
        value={draft}
        placeholder="0"
        onFocus={() => {
          focused.current = true
          before.current = points
        }}
        onChange={(event) => {
          setDraft(event.target.value)
          // Each number on the way saves, so an entry that ends as none, such as 1001 or 2.5, puts back the points from
          // before typing rather than leaving the last number it passed through.
          const next = typedPoints(event.target.value) ?? before.current
          if (next !== points) onChange(next)
        }}
        onBlur={() => {
          focused.current = false
          setDraft(String(points))
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        className="readout h-6 w-16 min-w-0 rounded-sm border border-runner bg-transparent px-1 text-center text-sm outline-none [appearance:textfield] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <CountButton label="More points" repeat onClick={points < CUSTOM_POINTS_MAX ? () => step(POINTS_STEP) : undefined} />
    </span>
  )
}

/**
 * What a unit costs, as the figure its row shows, at the end of the pane's header. A customisation's points read in its
 * colour, from the cost without them; in customise mode the cost opens them, as every other figure opens its stepper.
 */
export function UnitCost({ points, custom = 0, onChange }: { points: number; custom?: number; onChange?: (custom: number) => void }) {
  const figure = (
    <>
      {points}
      <span className="sr-only"> pts</span>
    </>
  )
  const look = `figure ml-auto text-2xl leading-none ${custom ? 'text-custom' : 'text-bone'}`
  if (onChange)
    return (
      <Popover>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={`Change points, ${points}`}
              className={`${look} rounded-sm px-1.5 py-1 outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary aria-expanded:bg-raised ${custom ? 'bg-custom/10' : ''}`}
            />
          }
        >
          {figure}
        </PopoverTrigger>
        <PopoverContent align="end" side="bottom" className="w-auto p-2.5 text-bone">
          <PopoverTitle className="sr-only">Change points</PopoverTitle>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-dim">Points</span>
            <CustomPoints points={custom} onChange={onChange} />
          </div>
          <p className="mt-1.5 text-xs text-faint">Added to the unit’s cost and the list’s total</p>
        </PopoverContent>
      </Popover>
    )
  if (!custom) return <span className={`${look} pl-3`}>{figure}</span>
  return (
    <span className={`${look} pl-3`}>
      <HoverTooltip
        className="text-custom"
        label={`${points} pts, ${signedLabel(custom)} by Custom`}
        title="Modified points"
        // A unit never costs less than 0, so one brought there doesn't say what it cost before.
        body={points > 0 ? `${points - custom} → ${points}` : `${signedLabel(custom)} points`}
        note="Modified by Custom"
      >
        {points}
      </HoverTooltip>
    </span>
  )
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

/**
 * The abilities a player wrote for a unit, as the last of its own abilities. With `onChange`, while customise mode is on,
 * they are fields to write them in; otherwise they read as anyone the list is shared with sees them, or not at all.
 */
export function customAbilities({
  custom,
  onChange,
  showPoints = false,
}: {
  custom: CustomUnit | undefined
  onChange?: (custom: CustomUnit) => void
  /** Says the points change too, where no cost beside the unit's name marks it. */
  showPoints?: boolean
}) {
  const points = showPoints ? (custom?.points ?? 0) : 0
  if (onChange) return <CustomAbilityFields custom={custom ?? {}} onChange={onChange} />
  const written = (custom?.abilities ?? []).filter((ability) => ability.name.trim())
  if (!written.length && !points) return null
  return (
    <>
      {written.map((ability, position) => (
        // oxlint-disable-next-line react/no-array-index-key -- Abilities never reorder, and two can share a name.
        <article key={position} className={ABILITY_ROW}>
          <h3 className="text-xs text-custom">{ability.name}</h3>
          {ability.description ? <p className="mt-0.5 text-xs whitespace-pre-line text-dim">{ability.description}</p> : null}
        </article>
      ))}
      {points ? (
        <p className={`${ABILITY_ROW} text-xs`}>
          <span className="text-dim">Custom points </span>
          <span className="readout text-custom">{signedLabel(points)}</span>
        </p>
      ) : null}
    </>
  )
}

/** A row of the pane's Abilities, as `AbilitySummary` rules each. */
const ABILITY_ROW = 'border-b border-edge bleed-px-2 py-2.5'

function CustomAbilityFields({ custom, onChange }: { custom: CustomUnit; onChange: (custom: CustomUnit) => void }) {
  const id = useId()
  const abilities = custom.abilities ?? []
  const withAbilities = (next: CustomUnit['abilities'] & object) => {
    const { abilities: _previous, ...rest } = custom
    return next.length ? { ...rest, abilities: next } : rest
  }
  const change = (position: number, field: 'name' | 'description', value: string) =>
    onChange(withAbilities(abilities.map((ability, index) => (index === position ? { ...ability, [field]: value } : ability))))
  return (
    <>
      {abilities.map((ability, position) => (
        // oxlint-disable-next-line react/no-array-index-key -- Abilities never reorder, and each field is controlled.
        <div key={position} className={`${ABILITY_ROW} space-y-1.5`}>
          <div className="flex items-end gap-1.5">
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor={`${id}-ability-${position}`}>Ability name</Label>
              <Input
                id={`${id}-ability-${position}`}
                value={ability.name}
                maxLength={CUSTOM_ABILITY_NAME_MAX_LENGTH}
                autoComplete="off"
                onChange={(event) => change(position, 'name', event.target.value)}
              />
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${ability.name.trim() || 'ability'}`}
              className="mb-0.5 text-faint hover:text-bone"
              onClick={() => onChange(withAbilities(abilities.filter((_, index) => index !== position)))}
            >
              <Trash2 aria-hidden />
            </Button>
          </div>
          <Textarea
            aria-label={`What ${ability.name.trim() || 'the ability'} does`}
            value={ability.description}
            maxLength={CUSTOM_ABILITY_DESCRIPTION_MAX_LENGTH}
            rows={2}
            placeholder="What it does at the table"
            onChange={(event) => change(position, 'description', event.target.value)}
          />
          <AbilityGrants
            ability={ability}
            onChange={(next) => onChange(withAbilities(abilities.map((each, index) => (index === position ? next : each))))}
          />
        </div>
      ))}
      {abilities.length < CUSTOM_ABILITIES_MAX ? (
        <div className={ABILITY_ROW}>
          <Button variant="outline" size="sm" onClick={() => onChange(withAbilities([...abilities, { name: '', description: '' }]))}>
            <Plus aria-hidden /> Add ability
          </Button>
        </div>
      ) : null}
    </>
  )
}
