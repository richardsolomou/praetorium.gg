import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ChevronRight, Eye } from 'lucide-react'
import { buttonClass } from '../../components/buttonClass'
import { battleStage } from '../../battleStage'
import { logoUrl } from '../../brand'
import { sideFactions, summarySides, type SummarySide } from '../../battleSummary'
import type { Battle } from '../battles/battle'
import { useSideDisposition } from '../battles/BattleCard'
import { dispositionTag } from '../../components/rosterSetup'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { HeaderArt } from '../../components/HeaderArt'
import { SOURCE } from '../../projectLinks'
import { AppBand } from './HomeApps'
import { nameColour } from '../../playerName'
import { pointsLabel } from '../../../core/battleFormat'
import { factionColour } from '../../../core/factionColours'

/**
 * Without a public battle a wide screen's slot shows the logo, so the hero beside it keeps its size; a narrow screen leaves
 * it out.
 */
export function HomeHero({ battle, guestDraft }: { battle?: Battle; guestDraft?: ReactNode }) {
  return (
    <section className="masthead-bleed relative isolate overflow-hidden border-b border-edge bg-masthead">
      {battle ? <HeroArmies battle={battle} /> : null}
      <div className="relative mx-auto grid w-full max-w-6xl gap-8 px-5 py-10 sm:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-center lg:gap-14">
        <div>
          <h1 className="text-[2.5rem] leading-[0.95] sm:text-6xl">
            Build your army.
            <span className="block">Track every game.</span>
          </h1>
          <p className="mt-5 max-w-xl font-rules text-base text-bone/85 sm:text-lg">
            A free Warhammer 40,000 army builder, combat simulator and battle tracker.
          </p>
          {/* Sign in stays here because offering a signed-out player only sign-up is how they end up with a second account. */}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:mt-8 sm:flex sm:flex-wrap sm:items-center">
            <Link to="/rosters" search={{ view: 'discover' }} className={buttonClass({ size: 'lg', className: 'col-span-2' })}>
              Discover armies
            </Link>
            <Link to="/rosters/new" className={buttonClass({ variant: 'outline', size: 'lg', className: 'col-span-2' })}>
              Build an army
            </Link>
            <Link to="/sign-in" search={{ next: undefined, join: true }} className={buttonClass({ variant: 'outline', size: 'lg' })}>
              Create a free account
            </Link>
            <Link to="/sign-in" search={{ next: undefined }} className={buttonClass({ variant: 'ghost', size: 'lg' })}>
              Sign in
            </Link>
          </div>
          <p className="mt-4 text-sm text-faint">
            No account needed. Free and{' '}
            <a
              href={SOURCE}
              className="text-bone underline underline-offset-4 hover:text-parchment"
              rel="noreferrer noopener"
              target="_blank"
            >
              open source
            </a>
            .
          </p>
          {guestDraft}
        </div>
        {battle ? <HeroBattle battle={battle} /> : <HeroMark />}
      </div>
      <AppBand />
    </section>
  )
}

const factionColours = (factions: readonly FactionPresentation[]) =>
  factions.map((faction) => factionColour(faction.slug, faction.displayName))

/** The featured game's two armies, either side of its card and clear of the headline. */
function HeroArmies({ battle }: { battle: Battle }) {
  const armies = sideFactions(summarySides(battle))
  const [ours, theirs] = armies
  return (
    <>
      <HeaderArt colours={factionColours(armies)} facing bright />
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden opacity-15">
        {ours ? (
          <span className="absolute top-2 -right-12 lg:top-8 lg:right-[max(24rem,calc(50%-11rem))]">
            <FactionMark faction={ours} art edition={null} className="size-44 lg:size-72" />
          </span>
        ) : null}
        {theirs ? (
          <span className="absolute -right-10 bottom-0 max-lg:hidden">
            <FactionMark faction={theirs} art edition={null} className="size-72" />
          </span>
        ) : null}
      </div>
    </>
  )
}

/** The featured game as its scoreboard: a side at each end, as `GameBand` shows a player their own. */
function HeroBattle({ battle }: { battle: Battle }) {
  const sides = summarySides(battle)
  const [ours, theirs] = sides
  const stage = battleStage(battle.status)
  return (
    <Link
      to="/battles/$token"
      params={{ token: battle.token }}
      data-home-featured
      className="group relative isolate block w-full max-w-md overflow-hidden rounded-xl border border-edge bg-masthead shadow-lifted transition-colors hover:border-runner-hi"
    >
      <HeaderArt colours={factionColours(sideFactions(sides))} facing bright />
      <span className="flex flex-col items-center gap-2 px-5 pt-5 text-center">
        <span data-battle-status={battle.status} className={`chip gap-1.5 ${stage.tint}`}>
          <Eye className="size-3.5" aria-hidden /> {stage.name}
        </span>
        <span className="text-xs text-dim">
          {battle.status === 'playing'
            ? `Round ${battle.round} · ${battle.phase} phase`
            : battle.settings.limit
              ? pointsLabel(battle.settings.limit)
              : 'Casual battle'}
        </span>
      </span>
      <span className="figure mt-3 block text-center text-6xl leading-none whitespace-nowrap text-bone">
        {ours?.score ?? 0}–{theirs?.score ?? 0}
      </span>
      <span className="mt-4 grid grid-cols-2 gap-6 px-5 pb-5">
        <HeroSide side={ours} />
        <HeroSide side={theirs} mirrored />
      </span>
      <span className="flex items-center justify-center gap-1 border-t border-edge px-5 py-3 text-sm font-semibold text-bone/85 group-hover:text-parchment">
        Watch this battle
        <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </span>
    </Link>
  )
}

function HeroSide({ side, mirrored = false }: { side?: SummarySide; mirrored?: boolean }) {
  const seats = side?.seats ?? []
  const disposition = useSideDisposition(side)
  const armies = new Set(seats.map(({ faction, army }) => faction?.displayName ?? army ?? 'List not attached'))
  return (
    <span className={cn('block min-w-0', mirrored && 'text-right')}>
      {seats.length ? (
        seats.map(({ player }) => (
          <span
            key={player.id || player.name}
            className="block text-lg leading-tight font-bold break-words"
            style={player.id ? nameColour(player) : undefined}
          >
            {player.name}
          </span>
        ))
      ) : (
        <span className="block text-lg leading-tight font-bold text-faint">Open seat</span>
      )}
      {[...armies].map((army) => (
        <span key={army} className="mt-1 block text-xs text-dim">
          {army}
        </span>
      ))}
      {disposition ? <span className={cn(dispositionTag(disposition.id), 'mt-2 inline-block')}>{disposition.name}</span> : null}
    </span>
  )
}

function HeroMark() {
  return (
    <div className="hidden place-items-center rounded-3xl border-2 border-runner p-10 lg:grid" aria-hidden>
      <div className="grid size-36 place-items-center rounded-full border-2 border-runner-hi bg-panel">
        <img src={logoUrl} alt="" className="size-24" />
      </div>
    </div>
  )
}
