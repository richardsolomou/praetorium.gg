import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const UNITS = [
  { name: 'Captain', points: 80 },
  { name: 'Intercessor Squad', points: 85 },
  { name: 'Redemptor Dreadnought', points: 195 },
]
/** Odds of each number of wounds, as a share of the likeliest; the last few would destroy the target. */
const ODDS = [8, 16, 30, 52, 78, 100, 88, 62, 40, 22, 12, 6]
const DESTROYS_FROM = 8
const PHASES = ['CMD', 'MOVE', 'SHOOT', 'CHG', 'FIGHT', 'END']
const PLAYING = 2

function ListPicture() {
  return (
    <>
      {UNITS.map(({ name, points }) => (
        <span key={name} className="flex items-baseline justify-between border-b border-edge py-1.5 text-sm nth-[3]:border-0">
          {name}
          <span className="font-display font-bold tabular-nums">{points}</span>
        </span>
      ))}
      <span className="mt-1 flex items-baseline justify-between">
        <span className="font-display text-3xl leading-none font-bold tabular-nums">
          1985<span className="text-base text-dim">/2000</span>
        </span>
        <span className="text-sm text-achieved">Legal</span>
      </span>
    </>
  )
}

function OddsPicture() {
  return (
    <>
      <span className="flex items-end gap-6">
        <span>
          <span className="block font-display text-5xl leading-none font-bold tabular-nums">21%</span>
          <span className="mt-1 block text-xs text-dim">chance to destroy</span>
        </span>
        <span>
          <span className="block font-display text-xl leading-none font-bold tabular-nums">13.4</span>
          <span className="mt-1 block text-xs text-dim">wounds lost</span>
        </span>
      </span>
      <span className="mt-4 flex h-12 items-end gap-1">
        {ODDS.map((share, at) => (
          <span
            key={share}
            className={cn('flex-1 rounded-t-xs', at < DESTROYS_FROM ? 'bg-bone/30' : 'bg-bone/90')}
            style={{ height: `${share}%` }}
          />
        ))}
      </span>
    </>
  )
}

function GamePicture() {
  return (
    <>
      <span className="flex items-center justify-between text-sm leading-snug">
        <span>
          <span className="block font-bold">You</span>
          <span className="text-dim">Necrons</span>
        </span>
        <span className="font-display text-5xl leading-none font-bold whitespace-nowrap tabular-nums md:max-lg:text-2xl">47–26</span>
        <span className="text-right">
          <span className="block font-bold">Rival</span>
          <span className="text-dim">Orks</span>
        </span>
      </span>
      <span className="mt-6 grid grid-cols-6 gap-1.5">
        {PHASES.map((phase, at) => (
          <span
            key={phase}
            className={cn(
              'border-t-3 pt-1.5 text-center text-2xs font-semibold',
              at < PLAYING ? 'border-bone/40 text-faint' : at === PLAYING ? 'border-bone text-bone' : 'border-edge text-faint',
            )}
          >
            {/* Three cards side by side on a tablet have room for the current phase's name only. */}
            <span className={cn('whitespace-nowrap', at !== PLAYING && 'md:max-lg:invisible')}>{phase}</span>
          </span>
        ))}
      </span>
    </>
  )
}

const STEPS: readonly { title: string; text: string; link: '/rosters' | '/simulator' | '/battles'; action: string; picture: ReactNode }[] =
  [
    {
      title: 'Build your list',
      text: 'Live points and legality as you add units. Or import a list you already have.',
      link: '/rosters',
      action: 'Open the army builder',
      picture: <ListPicture />,
    },
    {
      title: 'Test your matchups',
      text: 'See the odds of any unit shooting or fighting another.',
      link: '/simulator',
      action: 'Open the simulator',
      picture: <OddsPicture />,
    },
    {
      title: 'Track the game',
      text: 'Adds your CP, checks your stratagems and asks what each card scored.',
      link: '/battles',
      action: 'See the battle tracker',
      picture: <GamePicture />,
    },
  ]

export function HomeSteps() {
  return (
    <section aria-labelledby="home-steps">
      <h2 id="home-steps" className="text-2xl leading-none sm:text-3xl">
        From list to final score
      </h2>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {STEPS.map(({ title, text, link, action, picture }) => (
          <li key={title} className="flex min-w-0">
            <Link
              to={link}
              className="group flex w-full min-w-0 flex-col overflow-hidden part transition-colors hover:border-runner-hi hover:bg-raised"
            >
              {/* An example drawn from the app's own parts, so it says nothing the words below don't. */}
              <span aria-hidden className="flex flex-col justify-center border-b border-edge bg-masthead px-5 py-5 md:h-48">
                {picture}
              </span>
              <span className="flex flex-1 flex-col p-5">
                <span className="text-lg leading-tight font-bold">{title}</span>
                <span className="mt-2 flex-1 font-rules text-sm leading-relaxed text-dim">{text}</span>
                <span className="mt-4 flex items-center gap-1 text-sm font-semibold text-bone/85 group-hover:text-parchment">
                  {action}
                  <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
