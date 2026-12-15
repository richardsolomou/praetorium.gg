import { Link } from '@tanstack/react-router'
import { ClipboardPaste, Code, Coffee, Heart } from 'lucide-react'
import { buttonClass } from '../../components/buttonClass'
import { KOFI, SOURCE, SPONSOR } from '../../projectLinks'
import { FEATURES, type FeatureId } from '../features/featureList'

const byId = (ids: readonly FeatureId[]) => ids.map((id) => FEATURES.find((feature) => feature.id === id)!)

// Each entry opens its section on the features page. King of the Colosseum is a list format there; home keeps it with games.
const COLUMNS = [
  { heading: 'Lists', features: byId(['optimizer', 'grades', 'tournament-lists', 'points-updates', 'collection']) },
  { heading: 'Games', features: byId(['reminders', 'replay', 'play-your-way', 'groups', 'colosseum']) },
]

export function HomeFeatures() {
  return (
    <section data-home-features>
      <h2 className="text-2xl leading-none sm:text-3xl">For your lists and your games</h2>
      <div className="mt-5 grid gap-x-10 gap-y-6 md:grid-cols-2">
        {COLUMNS.map(({ heading, features }) => (
          <div key={heading} className="min-w-0">
            <h3 className="eyebrow text-faint">{heading}</h3>
            <ul className="runner phone-bleed mt-2">
              {features.map(({ id, icon: Icon, title, text }) => (
                <li
                  key={id}
                  className="min-w-0 border-b border-edge py-3.5 pr-(--phone-bleed) pl-[max(--spacing(2),var(--phone-bleed,0px))] last:border-0"
                >
                  <h4 className="font-sans text-base leading-tight font-bold normal-case">
                    <Link to="/features" hash={id} className="inline-flex items-center gap-2 hover:text-parchment">
                      <Icon className="size-4 shrink-0 text-dim" aria-hidden />
                      {title}
                    </Link>
                  </h4>
                  <p className="mt-1 text-sm leading-relaxed text-dim">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

export function HomeIncluded() {
  return (
    <section data-home-included className="grid gap-4 lg:grid-cols-2">
      <div className="min-w-0 part p-5 sm:p-6">
        <h2 className="text-2xl leading-none">All free. No subscription.</h2>
        <p className="mt-4 max-w-2xl font-rules text-bone/80">
          Every feature is free. Save lists and play with an account. Help keep it running:{' '}
          <a
            href={SPONSOR}
            className="text-info underline underline-offset-4 hover:text-parchment"
            rel="noreferrer noopener"
            target="_blank"
          >
            sponsor it on GitHub
          </a>{' '}
          or{' '}
          <a href={KOFI} className="text-info underline underline-offset-4 hover:text-parchment" rel="noreferrer noopener" target="_blank">
            donate on Ko-fi
          </a>
          . Sponsors get a badge, not extra features.
        </p>
        <p className="mt-3 max-w-2xl font-rules text-bone/80">
          Once a visit has finished downloading, the reference, the simulator and your saved lists keep working offline.
        </p>
      </div>
      <aside data-home-import className="part p-5 sm:p-6">
        <ClipboardPaste className="size-6 text-info" aria-hidden />
        <h2 className="mt-4 text-2xl leading-none text-balance">Bring your existing lists</h2>
        <p className="mt-2 font-rules text-sm leading-relaxed text-dim">
          Paste a list from the official app, New Recruit, BattleBase and others, or a Praetorium exchange code. Review any unmatched units
          or options.
        </p>
        <Link to="/rosters" search={{ import: true }} className={buttonClass({ variant: 'outline', className: 'mt-5 w-full' })}>
          Try importing a list
        </Link>
      </aside>
    </section>
  )
}

export function HomeClosing() {
  return (
    <section className="masthead-bleed relative overflow-hidden border-t border-edge bg-masthead [--band-bottom:0px] [--band-top:1px]">
      <div className="relative mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-10 sm:px-6 md:flex-row md:items-end md:justify-between md:py-16">
        <div>
          <h2 className="text-4xl leading-[0.9] sm:text-6xl">
            Build a list.
            <span className="block">Play the game.</span>
          </h2>
          <p className="mt-5 max-w-md font-rules text-dim">Free to use, and open source.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link to="/sign-in" search={{ next: undefined, join: true }} className={buttonClass({ size: 'lg' })}>
            Create an account
          </Link>
          <a href={SOURCE} className={buttonClass({ variant: 'outline', size: 'lg' })} rel="noreferrer noopener" target="_blank">
            <Code /> View the source
          </a>
          <a href={SPONSOR} className={buttonClass({ variant: 'outline', size: 'lg' })} rel="noreferrer noopener" target="_blank">
            <Heart /> Sponsor
          </a>
          <a href={KOFI} className={buttonClass({ variant: 'outline', size: 'lg' })} rel="noreferrer noopener" target="_blank">
            <Coffee /> Donate
          </a>
        </div>
      </div>
    </section>
  )
}
