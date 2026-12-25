import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { useEffect, useEffectEvent, useState } from 'react'
import { battleSizeName } from '../../../core/battle'
import { COMBAT_PATROL, PATROL_LIMIT } from '../../../core/combatPatrol'
import { shelve } from './builder/factions'
import { buttonClass } from '../../components/buttonClass'
import { FactionMark } from '../../components/FactionMark'
import { FullPageState, PageState } from '../../components/PageState'
import { Problem } from '../../components/Problem'
import { SearchField } from '../../components/SearchField'
import { SectionHeading } from '../../components/SectionHeading'
import { useFavouriteFactions } from '../../favouriteFactions'
import { factionIndexQuery, meQuery, playerDefaultsQuery } from '../../queries'
import { matchesSearch } from '../../text'
import { useClientValue } from '../../useClientValue'
import { advanceOnboarding } from '../onboarding/onboarding'
import { GuideHelp } from '../onboarding/GuideHelp'
import { EMPTY_SETUP, GUEST_PATH, type GuestDraft, peekGuestDraft, readGuestDraft } from './guestDraft'
import { useNewRoster } from './newRoster'
import { PatrolField } from './PatrolField'
import { BattleSizeRows, SetupPicker } from './RosterSetupBar'
import type { RosterSetupFactionOption } from './RosterSetupDialog'
import type { MissionReference } from './rosterStart'

/**
 * A roster before it has a faction, laid out as the builder it becomes. Nothing is saved until a faction is chosen, so
 * leaving keeps no empty list; its detachments and everything else are chosen in the builder.
 */
export function NewRosterPage({ limit: asked, reference }: { limit?: number; reference?: MissionReference }) {
  const { data: me } = useQuery(meQuery())
  const { data: index } = useQuery(factionIndexQuery())
  const { data: defaults } = useQuery({ ...playerDefaultsQuery(), enabled: Boolean(me) })
  // Another tab can keep a visitor's one roster while this page is open, so a choice looks again before it would replace it.
  const [found, setFound] = useState<GuestDraft | null>(null)
  const device = useClientValue(peekGuestDraft, null) ?? found
  const create = useNewRoster(reference, { replace: true })
  const { favourites } = useFavouriteFactions()
  const [query, setQuery] = useState('')
  const [chosenSize, setChosenSize] = useState(asked)
  // The list this page just made is the device's one roster too, while its builder opens.
  const [leaving, setLeaving] = useState(false)
  const [choosingSize, setChoosingSize] = useState(false)
  // A faction with several Combat Patrols, whose patrol is still to choose.
  const [patrolFaction, setPatrolFaction] = useState<RosterSetupFactionOption | null>(null)
  const started = useEffectEvent(() => {
    // A visitor already keeping their one roster is offered nothing to start.
    if (me || !peekGuestDraft()) posthog.capture('roster_creation_started', reference ? { reference } : undefined)
  })
  useEffect(() => started(), [])

  if (!me && device && !leaving)
    return (
      <FullPageState
        title="This device keeps one roster"
        explanation="Without an account, you can build one roster at a time. A free account keeps as many as you like, and this one moves into it."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link to="/rosters/$id" params={{ id: device.id }} className={buttonClass({ variant: 'outline' })}>
              Open your roster
            </Link>
            <Link to="/sign-in" search={{ next: GUEST_PATH, join: true }} className={buttonClass()}>
              Create an account
            </Link>
          </div>
        }
      />
    )
  if (!index)
    return <FullPageState loading title="Getting army data ready" explanation="Factions and their units will be available shortly." />

  const limit = chosenSize ?? defaults?.battleSize ?? EMPTY_SETUP.limit
  const patrols = limit === PATROL_LIMIT
  const offered = index.factions.filter((faction) => faction.isDefault && (!patrols || faction.patrols?.length))
  const matching = offered.filter((faction) => matchesSearch(`${faction.displayName} ${faction.name}`, query))
  const favouriteFactions = matching.filter((faction) => favourites.has(faction.id))
  const shelves = shelve(matching)
  const start = (faction: RosterSetupFactionOption, detachmentIds: string[] = []) => {
    const kept = me ? null : readGuestDraft()
    if (kept) return setFound(kept)
    setLeaving(true)
    advanceOnboarding('roster', 'roster-faction', 'roster-detachment')
    // The size is sent only when chosen here, so a player's own default still applies where it has not loaded yet.
    create.start({ catalogueId: faction.id, detachmentIds, ...(chosenSize === undefined ? {} : { limit: chosenSize }) })
  }
  const busy = leaving && !create.saveError
  const choose = (faction: RosterSetupFactionOption) => {
    if (!patrols) start(faction)
    else if (faction.patrols?.length === 1) start(faction, [faction.patrols[0]!.id])
    else setPatrolFaction(faction)
  }

  return (
    <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col" aria-busy={busy}>
      <header className="masthead-bleed relative border-b border-edge bg-void px-4 pt-3 pb-2.5 [--band:var(--color-void)]">
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex-1 font-display text-[1.4375rem] leading-9 font-bold md:text-2xl">New roster</h1>
          <GuideHelp task="roster">Build guide</GuideHelp>
        </div>
        <div data-slot="roster-setup-bar" className="mt-1 -ml-1.5 flex flex-wrap items-center gap-x-1 text-xs text-dim">
          <span className="px-1.5">{patrolFaction ? patrolFaction.displayName : 'Choose a faction'}</span>
          <SetupPicker
            label="Battle size"
            value={patrols ? COMBAT_PATROL : battleSizeName(limit)}
            open={choosingSize}
            onOpenChange={setChoosingSize}
          >
            <div className="p-(--gutter)">
              <p className="rubric">Battle size</p>
              <BattleSizeRows
                limit={limit}
                patrols={index.factions.some((faction) => faction.patrols?.length)}
                onChoose={(next) => {
                  setChosenSize(next)
                  setPatrolFaction(null)
                  setChoosingSize(false)
                }}
              />
            </div>
          </SetupPicker>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 [--gutter:--spacing(4)]">
        {create.saveError ? <Problem className="mb-3">{create.saveError}</Problem> : null}
        {patrolFaction ? (
          <>
            <PatrolField
              factionName={patrolFaction.displayName}
              patrols={patrolFaction.patrols}
              chosenId={undefined}
              onChoose={({ id }) => start(patrolFaction, [id])}
            />
            <button type="button" className={buttonClass({ variant: 'outline', className: 'mt-4' })} onClick={() => setPatrolFaction(null)}>
              Choose another faction
            </button>
          </>
        ) : (
          <div data-onboarding="setup-faction">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder="Find a faction"
              label="Find a faction"
              clearLabel="Empty the faction filter"
            />
            {favouriteFactions.length ? <Shelf title="Favourites" factions={favouriteFactions} busy={busy} onChoose={choose} /> : null}
            {shelves.map(({ heading, factions }) => (
              <Shelf key={heading} title={heading} factions={factions} busy={busy} onChoose={choose} />
            ))}
            {matching.length ? null : (
              <PageState
                className="mt-6"
                headingLevel={2}
                title="No factions match"
                explanation="Try a broader faction name or clear the search."
              />
            )}
          </div>
        )}
      </div>
    </main>
  )
}

function Shelf<Faction extends RosterSetupFactionOption>({
  title,
  factions,
  busy,
  onChoose,
}: {
  title: string
  factions: readonly Faction[]
  busy: boolean
  onChoose: (faction: Faction) => void
}) {
  return (
    <section data-shelf={title} className="mt-6">
      <SectionHeading title={title} count={factions.length} />
      <div className="phone-bleed grid sm:grid-cols-2 sm:gap-x-6 xl:grid-cols-3">
        {factions.map((faction) => (
          <button
            key={faction.id}
            type="button"
            aria-label={`Build ${faction.displayName}`}
            disabled={busy}
            className="flex min-h-14 items-center gap-3 border-t border-edge bleed-px-2 py-2 text-left transition-colors hover:bg-raised disabled:opacity-60"
            onClick={() => onChoose(faction)}
          >
            <FactionMark faction={faction} className="size-8" />
            <span className="min-w-0 flex-1 text-[0.9375rem] leading-snug font-bold text-balance text-bone">{faction.displayName}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
