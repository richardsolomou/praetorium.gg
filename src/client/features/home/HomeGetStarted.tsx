import { Link } from '@tanstack/react-router'
import { ScrollText, Upload } from 'lucide-react'
import { buttonClass } from '../../components/buttonClass'

/** For a player with neither a game nor a list: New battle stands above it, and a battle goes better with a list. */
export function HomeGetStarted({ inGroup }: { inGroup: boolean }) {
  return (
    <section data-home-get-started className="part p-5 sm:p-6">
      <p className="text-xs text-dim">Step 1 of {inGroup ? 2 : 3}</p>
      <h2 className="mt-1 text-2xl">Build a roster</h2>
      <p className="mt-2 text-sm text-dim">Points and legality update as you add units. Or import a list from another app.</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Link to="/rosters/new" className={buttonClass({ variant: 'outline' })}>
          <ScrollText aria-hidden /> Build a roster
        </Link>
        <Link to="/rosters" search={{ import: true }} className={buttonClass({ variant: 'outline' })}>
          <Upload aria-hidden /> Import
        </Link>
      </div>
      <ol start={2} className="mt-5 list-inside list-decimal space-y-1 border-t border-edge pt-4 text-sm text-dim">
        <li>Track a game</li>
        {inGroup ? null : <li>Group your friends to keep score between you</li>}
      </ol>
    </section>
  )
}
