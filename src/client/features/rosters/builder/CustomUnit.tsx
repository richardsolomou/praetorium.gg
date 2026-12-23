import { Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CustomUnit } from '../../../../core/customUnits'
import { ConfirmDialog } from '../../../components/ConfirmDialog'
import { CountButton } from '../../../components/Stepper'
import { signedLabel } from '../../../text'
import { CUSTOM_POINTS_MAX, shownCustom, typedPoints } from '../customUnitPicks'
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
 * Customise mode, a state of the open pane apart from the unit's customisation: on for the unit whose menu turned it on,
 * off once the player presses Done, opens another unit or closes the pane, so a customised unit opens again as its readers
 * see it. `openKey` is the key of the unit the pane shows, if any; `takenIn` counts the takes-in that number the units
 * afresh (`usePicks`), after which the same key may name another unit, so one ends the mode too. `revealing` holds from
 * the mode turning on until the section has scrolled itself into view (`revealed`), and goes with the mode.
 */
export function useCustomiseMode(openKey: number | undefined, takenIn = 0) {
  const [mode, setMode] = useState<{ key: number; takenIn: number; revealing: boolean } | null>(null)
  const on = mode !== null && mode.key === openKey && mode.takenIn === takenIn
  if (mode !== null && !on) setMode(null)
  const start = useCallback((key: number) => setMode({ key, takenIn, revealing: true }), [takenIn])
  const done = useCallback(() => setMode(null), [])
  const revealed = useCallback(() => setMode((current) => current && { ...current, revealing: false }), [])
  return { customising: on, revealing: on && mode.revealing, start, done, revealed }
}

/**
 * Done, in the pane's header, takes away the button that held focus, so focus moves to what the pane still shows: the
 * section a customised unit keeps, else the pane's title.
 */
export function focusAfterCustomising(done: Element, customised: boolean) {
  const pane = done.closest('[data-pane]')
  pane?.querySelector<HTMLElement>(customised ? '[data-custom-unit]' : '[data-pane-title]')?.focus({ preventScroll: true })
}

/**
 * The points a customisation adds or takes away, and the abilities the player wrote, beside the unit's Enhancements.
 * Outside customise mode, or without `onChange`, it reads them out, as anyone the list is shared with sees them.
 */
export function CustomUnitSection({
  custom,
  customising = false,
  onChange: edited,
  onRemove,
  reveal = false,
  onRevealed,
}: {
  custom: CustomUnit
  /** Customise mode is on for the unit (`useCustomiseMode`), so the section shows its controls. */
  customising?: boolean
  onChange?: (custom: CustomUnit) => void
  /** Puts the unit back as its datasheet prints it, once the player confirms it. */
  onRemove?: () => void
  /** Just turned on: the pane, which opens at the top of a tall loadout, scrolls to the fields and keeps them in view. */
  reveal?: boolean
  onRevealed?: () => void
}) {
  const id = useId()
  const [removing, setRemoving] = useState(false)
  // The confirmation goes with the mode: once a list taken in afresh ends it, the same unit may be another copy.
  if (removing && !customising) setRemoving(false)
  const onChange = customising ? edited : undefined
  const section = useRef<HTMLElement>(null)
  // Read when the reveal settles, so a parent drawing the callback afresh each render does not start it again.
  const revealed = useRef(onRevealed)
  useLayoutEffect(() => {
    revealed.current = onRevealed
  }, [onRevealed])
  useEffect(() => {
    const element = section.current
    if (!reveal || !element) return
    const show = () => element.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    show()
    // What the pane shows above the section, such as a unit's Enhancements, can still be loading and push it back out of
    // view, so it keeps itself in view while that settles, until the player scrolls, taps or types themselves.
    const grows = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(show)
    if (element.parentElement) grows?.observe(element.parentElement)
    const events = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const
    const settle = () => {
      grows?.disconnect()
      revealed.current?.()
    }
    for (const event of events) window.addEventListener(event, settle, { passive: true, once: true })
    const settled = window.setTimeout(settle, 2000)
    return () => {
      grows?.disconnect()
      window.clearTimeout(settled)
      for (const event of events) window.removeEventListener(event, settle)
    }
  }, [reveal])
  const points = custom.points ?? 0
  const abilities = custom.abilities ?? []
  const withPoints = (next: number) => {
    const { points: _previous, ...rest } = custom
    return next ? { ...rest, points: next } : rest
  }
  const withAbilities = (next: CustomUnit['abilities'] & object) => {
    const { abilities: _previous, ...rest } = custom
    return next.length ? { ...rest, abilities: next } : rest
  }
  const change = (position: number, field: 'name' | 'description', value: string) =>
    onChange?.(withAbilities(abilities.map((ability, index) => (index === position ? { ...ability, [field]: value } : ability))))
  const shown = shownCustom({ custom })
  // A confirmed removal takes away the button that held focus, so it moves to the points field (`focusAfterCustomising`).
  const removed = useRef(false)
  if (!onChange && !shown) return null
  return (
    <section ref={section} data-custom-unit tabIndex={-1} aria-labelledby={`${id}-heading`} className="outline-none">
      <h2 id={`${id}-heading`} className="rubric mb-3 flex items-center gap-2">
        Custom abilities and points {shown ? <CustomTag /> : null}
      </h2>
      <div className="space-y-3">
        {/* Turning the mode on scrolls here, past the statline and weapons a tall pane shows above, so this says where they
            are, in the words the statline's own hint uses. */}
        {onChange ? <p className="text-xs text-faint">Tap a figure in the statline or a weapon’s table above to change it.</p> : null}
        {onChange ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-dim">Points</span>
            <CustomPoints points={points} onChange={(next) => onChange(withPoints(next))} />
            <span className="text-xs text-faint">Counted in the list’s total</span>
          </div>
        ) : points ? (
          <p className="text-sm">
            <span className="text-dim">Points </span>
            <span className="readout">{signedLabel(points)}</span>
          </p>
        ) : null}
        {abilities.map((ability, position) =>
          onChange ? (
            // oxlint-disable-next-line react/no-array-index-key -- Abilities never reorder, and each field is controlled.
            <div key={position} className="space-y-1.5">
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
          ) : ability.name.trim() ? (
            // oxlint-disable-next-line react/no-array-index-key -- Abilities never reorder, and each field is controlled.
            <div key={position}>
              <p className="text-sm font-semibold text-achieved">{ability.name}</p>
              {ability.description ? <p className="mt-0.5 text-sm whitespace-pre-line text-dim">{ability.description}</p> : null}
            </div>
          ) : null,
        )}
        {onChange ? (
          <div className="flex flex-wrap items-center gap-2">
            {abilities.length < CUSTOM_ABILITIES_MAX ? (
              <Button variant="outline" size="sm" onClick={() => onChange(withAbilities([...abilities, { name: '', description: '' }]))}>
                <Plus aria-hidden /> Add ability
              </Button>
            ) : null}
            {shown && onRemove ? (
              // Amber sits too near the gold Custom tag above it, so this reads as the app's other removals that confirm.
              <Button variant="destructive" size="sm" onClick={() => setRemoving(true)}>
                Remove customisation
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      {onRemove ? (
        <ConfirmDialog
          open={removing && customising}
          title="Remove this unit’s customisation?"
          description="Its stats and points go back to its datasheet’s, the abilities you wrote go, and it plays as its datasheet prints it."
          cancel="Keep customisation"
          confirm="Remove customisation"
          destructive
          onClose={() => setRemoving(false)}
          onConfirm={() => {
            removed.current = true
            setRemoving(false)
            onRemove()
          }}
          finalFocus={() => {
            if (!removed.current) return true
            removed.current = false
            return section.current?.querySelector('input') ?? true
          }}
        />
      ) : null}
    </section>
  )
}
