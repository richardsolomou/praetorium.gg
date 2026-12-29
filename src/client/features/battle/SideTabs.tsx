import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { sideName, type Side } from '../../sides'
import { SideDot } from './PlayerName'
import type { Focus } from './useTrackerFocus'

/** On a phone, each side and the battle itself take turns under the score; from `lg` they are columns. */
export function SideTabs({
  focus,
  onFocus,
  home,
  theirs,
  oneSided,
  missingOn,
}: {
  focus: Focus
  onFocus: (focus: Focus) => void
  home?: Side
  theirs?: Side
  oneSided: boolean
  /** How much of a side is still to set up, or of the battle itself without one. */
  missingOn?: (side: number | undefined) => number
}) {
  const seated = home?.isViewer
  return (
    <Tabs value={focus} onValueChange={(value) => onFocus(value as Focus)} className="battle-focus-tabs lg:hidden">
      <TabsList className={`grid w-full ${oneSided ? 'grid-cols-2' : 'grid-cols-3'}`}>
        <TabsTrigger value="yours">
          {home ? <SideDot side={home.index} /> : null}
          {seated || !home ? 'Your side' : <span className="truncate">{sideName(home)}</span>}
          <MissingCount count={missingOn?.(home?.index)} />
        </TabsTrigger>
        <TabsTrigger value="battle">
          Battle
          <MissingCount count={missingOn?.(undefined)} />
        </TabsTrigger>
        {oneSided ? null : (
          <TabsTrigger value="theirs">
            {theirs ? <SideDot side={theirs.index} /> : null}
            {seated || !theirs ? 'Opponent' : <span className="truncate">{sideName(theirs)}</span>}
            <MissingCount count={missingOn?.(theirs?.index)} />
          </TabsTrigger>
        )}
      </TabsList>
    </Tabs>
  )
}

function MissingCount({ count }: { count?: number }) {
  return count ? (
    <span className="grid size-4.5 shrink-0 place-items-center rounded-full border border-parchment text-3xs font-semibold text-bone">
      {count}
      <span className="sr-only"> still to set up</span>
    </span>
  ) : null
}
