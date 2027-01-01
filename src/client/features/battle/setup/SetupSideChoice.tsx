import { Button } from '@/components/ui/button'
import type { Side } from '../../../sides'
import { SidePlayers } from '../PlayerName'
import { tint } from '../battleTints'
import { CHOOSABLE, CHOSEN } from './chrome'

const NONE_EMPTY: { index: number; name: string }[] = []

/** The legend is only the name this is found by: the dialog around it has already asked the question. */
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
  empty?: { index: number; name: string }[]
  chosen: number | null
  /** `open` is what pressing either side makes it, said until one is chosen. */
  roles: { chosen: string; other: string; open?: string }
  disabled: boolean
  onChoose: (index: number) => void
}) {
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {[...sides, ...empty].map((side) => {
          const picked = side.index === chosen
          const role = chosen === null ? roles.open : picked ? roles.chosen : roles.other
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
