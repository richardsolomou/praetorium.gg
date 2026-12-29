import { Link } from '@tanstack/react-router'
import {
  Bell,
  Boxes,
  Code,
  Coffee,
  Crosshair,
  Heart,
  Map as MapIcon,
  Printer,
  Radar,
  RefreshCw,
  RotateCcw,
  Swords,
  Trophy,
  Users,
  WandSparkles,
} from 'lucide-react'
import { buttonClass } from '../../components/buttonClass'
import { KOFI, SOURCE, SPONSOR } from '../../projectLinks'

const COLUMNS = [
  {
    heading: 'Lists',
    features: [
      {
        icon: WandSparkles,
        title: 'Optimize your wargear',
        text: 'Find the loadout that does most against a target, or run one whole list against another.',
      },
      {
        icon: Trophy,
        title: 'Tournament lists',
        text: 'Browse tournament lists from recent events that are still legal today, and copy one to edit.',
      },
      {
        icon: RefreshCw,
        title: 'Points updates',
        text: 'Saved lists a points or datasheet update changed are flagged, so nothing is out of date on game day.',
      },
      {
        icon: Boxes,
        title: 'Your collection',
        text: 'Mark the models you own and filter the builder to them.',
      },
      {
        icon: MapIcon,
        title: 'Deployment plans',
        text: 'Drag your units onto the mission’s layout, and shade what each one can’t see.',
      },
      {
        icon: Printer,
        title: 'Share and print',
        text: 'Send a link or a QR code, print the datasheets, or export to text and Tabletop Simulator.',
      },
    ],
  },
  {
    heading: 'Games',
    features: [
      {
        icon: Bell,
        title: 'Ability reminders',
        text: 'Your abilities come up in the phase they apply to, only on your screen.',
      },
      {
        icon: Radar,
        title: 'Enemy threats',
        text: 'See how far each of your opponent’s units can move and shoot, longest reach first.',
      },
      {
        icon: RotateCcw,
        title: 'Replay and record',
        text: 'Every turn is kept, so a disagreement can be settled afterwards. Games against friends count in your record.',
      },
      {
        icon: Swords,
        title: 'Play your way',
        text: 'Play 1v1, 2v1 or 2v2 with friends, or a practice game on your own to learn the tracker.',
      },
      {
        icon: Users,
        title: 'Friends and groups',
        text: 'Keep a running table with your group, or play a game where everyone seals a list first.',
      },
      {
        icon: Crosshair,
        title: 'King of the Colosseum',
        text: 'The 600-point format, with its own limits in the builder and its own battlefield at the table.',
      },
    ],
  },
]

export function HomeFeatures() {
  return (
    <section data-home-features>
      <h2 className="text-2xl leading-none sm:text-3xl">For your lists and your games</h2>
      <div className="mt-6 grid overflow-hidden part bg-masthead max-md:divide-y max-md:divide-edge md:grid-cols-2 md:divide-x md:divide-edge">
        {COLUMNS.map(({ heading, features }) => (
          <div key={heading} className="min-w-0 p-5 sm:p-6">
            <h3 className="text-xl leading-none">{heading}</h3>
            <ul className="mt-5 grid gap-4">
              {features.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex min-w-0 gap-3">
                  <Icon className="size-4 shrink-0 text-dim" aria-hidden />
                  <div className="min-w-0">
                    <h4 className="font-sans text-base leading-none font-bold normal-case">{title}</h4>
                    <p className="mt-1.5 text-sm leading-relaxed text-dim">{text}</p>
                  </div>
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
    <section
      data-home-included
      className="grid overflow-hidden part bg-masthead max-lg:divide-y max-lg:divide-edge lg:grid-cols-2 lg:divide-x lg:divide-edge"
    >
      <div className="min-w-0 p-5 sm:p-6">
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
      <aside data-home-import className="min-w-0 p-5 sm:p-6">
        <h2 className="text-2xl leading-none text-balance">Bring your existing lists</h2>
        <p className="mt-4 font-rules text-sm leading-relaxed text-dim">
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
