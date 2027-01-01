import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { type Side, sideName } from '../../../sides'
import { SideDot } from '../PlayerName'

/** A player reads the table as theirs and the opponent's; anyone else needs the names. */
export const sideLabel = (side: Side, sides: Side[]) =>
  side.isViewer ? 'Your side' : sides.some((other) => other.isViewer) ? 'Opponent' : sideName(side)

/** A side named as its tab is, for a dialog that shows both at once. */
export function SideLabel({ side, sides, note }: { side: Side; sides: Side[]; note?: string }) {
  return (
    <>
      <SideDot side={side.index} />
      <span>{sideLabel(side, sides)}</span>
      {note ? <span className="text-xs font-normal text-dim">{note}</span> : null}
    </>
  )
}

/** The battle page's own side tabs, for a phone's dialog: both sides one above the other would be a long scroll between them. */
export function SideSwitch({
  sides,
  shown,
  note,
  onShow,
}: {
  sides: Side[]
  shown: number
  note: (side: Side) => string | null
  onShow: (side: number) => void
}) {
  return (
    <Tabs value={String(shown)} onValueChange={(value) => onShow(Number(value))} className="battle-focus-tabs md:hidden">
      <TabsList className="grid w-full grid-cols-2">
        {sides.map((side) => (
          <TabsTrigger key={side.index} value={String(side.index)}>
            <SideDot side={side.index} />
            <span className="truncate">{sideLabel(side, sides)}</span>
            {note(side) ? <span className="readout text-xs text-dim">{note(side)}</span> : null}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
