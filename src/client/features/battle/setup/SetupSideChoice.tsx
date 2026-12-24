import { Button } from '@/components/ui/button'
import type { Side } from '../../../sides'
import { SidePlayers } from '../PlayerName'
import { tint } from '../battleTints'
import { CHOOSABLE, CHOSEN } from './chrome'

const NONE_EMPTY: { index: number; name: string }[] = []

/**
 * Pick a side, for the two questions setup asks about one.
 *
 * The legend is the name this is found by and nothing more: the dialog around it has
 * already asked the question, so printing it again over the two cards would say
 * everything on the screen twice.
 *
 * Each card carries who is on the side and what they brought, because these are
 * questions about the armies facing each other and a side name alone is not enough
 * to answer one at a table where nobody has memorised the seating.
 */
export function SetupSideChoice({
  label,
  sides,
  empty = NONE_EMPTY,
  chosen,
  roles,
  disabled,
  onChoose,
}: {
  label: string
  sides: Side[]
  /** Sides nobody sits on yet, by the name the page gives them, which the table may still answer for. */
  empty?: { index: number; name: string }[]
  chosen: number | null
  /** What each side becomes once one is picked: the one picked, then the other. */
  roles: { chosen: string; other: string }
  disabled: boolean
  onChoose: (index: number) => void
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {[...sides, ...empty].map((side) => {
          const picked = side.index === chosen
          const role = chosen === null ? null : picked ? roles.chosen : roles.other
          return (
            <Button
              key={side.index}
              variant="outline"
              aria-pressed={picked}
              disabled={disabled}
              // A button keeps its background inside its border, which would clip away the side's line drawn there.
              className={`h-auto min-w-0 flex-col items-stretch gap-1.5 border-t-2 bg-clip-border px-3 py-2.5 text-left whitespace-normal ${tint(side.index).edge} ${
                picked ? CHOSEN : CHOOSABLE
              }`}
              onClick={() => onChoose(side.index)}
            >
              {/* Unlinked throughout: the card itself is the control. */}
              {'name' in side ? (
                <span className="text-sm font-semibold text-dim">{side.name}</span>
              ) : (
                <SidePlayers side={side} linked={false} />
              )}
              {role ? <span className={`text-xs font-semibold ${picked ? tint(side.index).text : 'text-dim'}`}>{role}</span> : null}
            </Button>
          )
        })}
      </div>
    </fieldset>
  )
}
