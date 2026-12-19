import { Button } from '@/components/ui/button'
import { sameMissionId } from '../../../../core/legacyIds'
import type { DetachmentPrimary } from '../../../../shared/rulesCards'
import { SearchableSelect } from '../../../components/SearchableSelect'
import { type Side, sideName } from '../../../sides'
import { CHOOSABLE, CHOSEN } from './chrome'
import { patrolLabel, type usePatrolChoices } from './patrol'

/** As many as a side's own faction prints, which read as buttons; more are searched for. */
const BUTTONS_MAX = 4

/**
 * The primary a side plays on a pack that gives them by Detachment, as Combat Patrol: one of its faction's, as buttons
 * like the mission pack's, or, for a side the pack can't place, any faction's, searched for by faction.
 */
export function PatrolChoice({
  side,
  pack,
  choices,
  picked,
  disabled,
  onPick,
}: {
  side: Side
  pack: { name: string }
  choices: ReturnType<typeof usePatrolChoices>
  picked: string | null | undefined
  disabled: boolean
  onPick: (primary: DetachmentPrimary) => void
}) {
  const legend = `${pack.name} primary`
  if (choices.own && choices.choices.length <= BUTTONS_MAX)
    return (
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-dim">
          {legend}
          <span className="sr-only"> for {sideName(side)}</span>
        </legend>
        <div className="grid gap-2">
          {choices.choices.map((primary) => {
            const chosen = sameMissionId(primary.key, picked)
            return (
              <Button
                key={primary.key}
                variant="outline"
                aria-pressed={chosen}
                disabled={disabled}
                className={`h-auto min-h-11 justify-start px-3 py-2 text-left text-sm font-medium whitespace-normal ${chosen ? CHOSEN : CHOOSABLE}`}
                onClick={() => !chosen && onPick(primary)}
              >
                {patrolLabel(primary)}
              </Button>
            )
          })}
        </div>
      </fieldset>
    )
  const id = `patrol-${side.index}`
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium text-dim">
        {legend}
      </label>
      <SearchableSelect
        id={id}
        ariaLabel={`${legend} for ${sideName(side)}`}
        groups={choices.groups.map(([faction, primaries]) => ({
          label: faction,
          items: primaries.map((primary) => ({ label: patrolLabel(primary), value: primary.key })),
        }))}
        value={choices.choices.find((primary) => sameMissionId(primary.key, picked))?.key ?? ''}
        onValueChange={(key) => {
          const primary = choices.choices.find((candidate) => candidate.key === key)
          if (primary) onPick(primary)
        }}
        placeholder="Pick a primary"
        searchPlaceholder="Search primaries…"
        disabled={disabled}
        className="h-11 w-full"
      />
    </div>
  )
}
