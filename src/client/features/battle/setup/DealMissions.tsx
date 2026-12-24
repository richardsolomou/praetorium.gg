import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Secondary } from '../../../../core/battle'
import { type Side, sideName } from '../../../sides'
import { asSentence, formatList } from '../../../text'
import { tint } from '../battleTints'
import { SideNames } from '../PlayerName'
import { WarlordToggle } from './ArmySetup'
import { useDispositionNames } from './chrome'
import { PickPrimary, useSidePrep } from './Prep'
import type { SetupItem } from './setupItems'
import { SideDispositionChoice } from './SideDispositionChoice'
import type { BattleSetup } from './useBattleSetup'

/**
 * Both armies are in while the battle is scored by hand, so its missions can be dealt. The table asks for it with one press
 * and never finds it done: an undo brings hand scoring back, and this with it. Keeping hand scoring leaves one quiet line.
 */
export function DealMissions({ setup, item }: { setup: BattleSetup; item: SetupItem }) {
  const [one, two] = setup.table
  if (!one || !two) return null
  if (setup.handScoring)
    return (
      <div data-deal-missions="kept" className="phone-bleed flex min-h-15 items-center gap-3 border-y border-edge bleed-px-2 py-2">
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-dim">Mission cards</span>
          <span className="block font-semibold text-bone">Scoring by hand</span>
        </span>
        <Button variant="outline" size="sm" onClick={() => setup.keepHandScoring(false)}>
          Deal them instead
        </Button>
      </div>
    )
  return <Offer setup={setup} item={item} sides={[one, two]} />
}

function Offer({ setup, item, sides }: { setup: BattleSetup; item: SetupItem; sides: [Side, Side] }) {
  const nameDisposition = useDispositionNames()
  /** The primaries picked here on a pack that lets each side pick, held until the press that deals them. */
  const [picks, setPicks] = useState<Record<number, Secondary>>({})
  const preps = [useSidePrep(setup, sides[0]), useSidePrep(setup, sides[1])]
  const { standing, patrol, send } = setup
  const primaries = preps.map((prep, at) => (patrol ? (picks[sides[at]!.index] ?? prep.primary) : prep.primary))
  // Force Dispositions and Warlords are settled right here; anything else owed is said, with the way to it.
  const undecided = sides.filter(
    (side) => standing.sides[side.index]!.disposition === 'missing' && standing.sides[side.index]!.maySetDisposition,
  )
  const leaderless = sides.filter((side) => standing.sides[side.index]!.warlord === 'missing')
  const settlesHere = undecided.length > 0 || leaderless.length > 0
  const owed = patrol && primaries.every(Boolean) ? undefined : item.owed
  const ready = !owed && standing.mayDeal && primaries.every(Boolean) && preps.every((prep) => prep.whole)
  // The bonus is a side's, and hand scoring never paid it, so dealing the cards adds it at once.
  const paid = sides.filter((side) => side.armies.every((army) => army.painted))
  const deal = () => {
    // Undone, the battle is scored by hand again and this asks again, whatever was chosen before.
    setup.keepHandScoring(false)
    const [yours, theirs] = preps.map((prep, at) => prep.command({ primary: primaries[at] }))
    const { kind: _kind, ...deals } = theirs!
    // Both sides' cards go in one command, so it lands for both or for neither, and one undo takes it back.
    send?.({ ...yours!, deals })
  }
  return (
    <section
      data-deal-missions="offer"
      aria-labelledby="deal-missions-title"
      className="phone-bleed space-y-3 rounded-lg border border-parchment/60 bg-parchment/5 bleed-px-3 py-3 max-sm:rounded-none max-sm:border-x-0"
    >
      <h2 id="deal-missions-title" className="text-base font-semibold text-bone">
        Both armies are in. Deal the mission cards?
      </h2>
      {owed ? (
        <p className="text-sm text-bone">{settlesHere ? `First: ${owed.charAt(0).toLowerCase()}${owed.slice(1)}.` : asSentence(owed)}</p>
      ) : null}
      {undecided.map((side) => (
        <SideDispositionChoice key={side.index} side={side} nameDisposition={nameDisposition} send={(command) => send?.(command)} />
      ))}
      {leaderless.map((side) => (
        <div key={side.index} className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-dim">Warlord for {sideName(side)}</span>
          {side.armies
            .filter((army) => side.warlordChoices.includes(army.playerId))
            .map((army) => (
              <WarlordToggle key={army.playerId} side={side} army={army} busy={setup.busy} send={(command) => send?.(command)} />
            ))}
        </div>
      ))}
      {patrol && !setup.packProblem
        ? sides.map((side) => (
            <PickPrimary
              key={side.index}
              setup={setup}
              side={side}
              picked={picks[side.index]?.key ?? null}
              onPick={(primary) => setPicks((current) => ({ ...current, [side.index]: primary }))}
            />
          ))
        : null}
      {ready ? (
        <>
          <dl className="grid grid-cols-2 gap-3">
            {sides.map((side, at) => (
              <div key={side.index} className="min-w-0">
                <dt className={`truncate text-xs font-semibold ${tint(side.index).text}`}>
                  <SideNames side={side} />
                </dt>
                <dd className="font-semibold break-words text-bone">{primaries[at]!.name}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-pretty text-dim">
            The VP and CP so far stay. From here on you’re asked what you scored, and CP is added each Command phase.
            {paid.length
              ? ` ${formatList(paid.map(sideName))} ${paid.length > 1 ? 'each get' : 'gets'} 10 VP now for a battle ready army.`
              : null}
          </p>
        </>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {ready ? (
          <Button className="h-11 flex-1" disabled={setup.busy} onClick={deal}>
            Deal mission cards
          </Button>
        ) : owed && (!settlesHere || setup.retryRules) ? (
          <Button className="h-11 flex-1" onClick={() => setup.openDialog(setup.packProblem ? 'pack' : 'missions')}>
            Settle it now
          </Button>
        ) : null}
        <Button variant="outline" className="h-11 flex-1" onClick={() => setup.keepHandScoring(true)}>
          Keep scoring by hand
        </Button>
      </div>
    </section>
  )
}
