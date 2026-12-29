import { Link } from '@tanstack/react-router'
import { ScrollText, Upload } from 'lucide-react'
import type { ReactNode } from 'react'
import { buttonClass } from '../../components/buttonClass'

/** One step at a time: a game needs a list, so its step waits for one. */
export function HomeGetStarted({ hasRoster, inGroup, firstGame }: { hasRoster: boolean; inGroup: boolean; firstGame?: ReactNode }) {
  return (
    <section data-home-get-started className="part p-5 sm:p-6">
      <p className="text-xs text-dim">
        Step {hasRoster ? 2 : 1} of {inGroup ? 2 : 3}
      </p>
      <h2 className="mt-1 text-2xl">{hasRoster ? 'Track a game' : 'Build a roster'}</h2>
      <p className="mt-2 text-sm text-dim">
        {hasRoster
          ? 'Your opponent joins from a link on their phone. It adds your CP, checks your stratagems and scores the cards.'
          : 'Points and legality update as you add units. Or import a list from another app.'}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {hasRoster ? (
          firstGame
        ) : (
          <>
            <Link to="/rosters/new" className={buttonClass()}>
              <ScrollText aria-hidden /> Build a roster
            </Link>
            <Link to="/rosters" search={{ import: true }} className={buttonClass({ variant: 'outline' })}>
              <Upload aria-hidden /> Import
            </Link>
          </>
        )}
      </div>
      {hasRoster && inGroup ? null : (
        <ol start={hasRoster ? 3 : 2} className="mt-5 list-inside list-decimal space-y-1 border-t border-edge pt-4 text-sm text-dim">
          {hasRoster ? null : <li>Track a game</li>}
          {inGroup ? null : <li>Group your friends to keep score between you</li>}
        </ol>
      )}
    </section>
  )
}
