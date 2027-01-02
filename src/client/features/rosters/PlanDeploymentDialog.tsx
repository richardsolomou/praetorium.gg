import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Hourglass, MapPinned, Maximize, Minimize } from 'lucide-react'
import { type ComponentProps, type ReactNode, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import type { Deployment, TerrainLayout } from '../../../contracts/terrain'
import { terrainLayoutLabel } from '../../../contracts/terrainReference'
import { dispositionMatchups, matchupMission } from '../../../shared/gameReferences'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, useOpenedOnPhone } from '../../components/Dialog'
import { PageState } from '../../components/PageState'
import { PageTabsList } from '../../components/PageTabs'
import { dispositionTag } from '../../components/rosterSetup'
import { gameReferencesQuery, terrainMatchupIds, terrainReferencesQuery } from '../../queries'
import { useMediaQuery } from '../../useMediaQuery'
import { type DeploymentPlan, DeploymentPlanner, type PlannerHeader } from '../reference/missions/DeploymentPlanner'
import { TERRAIN_LAYOUT_TILE, TerrainLayoutFace } from '../reference/missions/MissionMatchupPage'
import { TerrainBoard, TRACED_NOTE } from '../reference/missions/TerrainBoard'
import { MeasureToggles, TerrainKey, TerrainKeyLine, useMeasurements } from '../reference/missions/TerrainLayoutDialogContent'
import type { TerrainTemplate } from '../reference/missions/terrainGeometry'
import { followUnits, plannedPlacements, unitIdentities } from '../reference/missions/deploymentPlans'
import { type PlannedRoster, useRosterBases } from '../reference/missions/useRosterBases'
import { AddPlanUnit } from './AddPlanUnit'
import { RESERVES_PLAN, ReservesPlan, type ReservesPlanProps } from './PlanReservesDialog'
import { nothingPlaced, type PlannedLayout, plannedLayoutKey, type DeploymentPlan as SavedPlan } from '../../../contracts/deploymentPlans'
import { type DeploymentPlans, type KeptBoard, useBoardPlan, useDrawnBattlefield, useSavedPlan } from './useDeploymentPlans'

type Step = { you?: string; opponent?: string; packId?: string; layoutId?: string }
const NO_TEMPLATES: TerrainTemplate[] = []
export type PlanTab = 'deployment' | 'reserves'

/** Tailwind's `lg`, where the planner's controls fit beside the board. */
const WIDE = '(min-width: 64rem)'
const PANEL = 'flex min-h-0 flex-col'

/** The matchup rows of the force disposition reference, as buttons. */
const MATCHUP_ROW =
  'grid min-h-11 w-full grid-cols-[minmax(0,10rem)_minmax(0,1fr)] items-center gap-3 bleed-px-2 py-2 text-left transition-colors hover:bg-raised focus-visible:-outline-offset-2 sm:grid-cols-[12rem_minmax(0,1fr)]'

/** A pairing the player plays, as a card naming the opponent's disposition and the primary mission it gives. */
const MATCHUP_CARD =
  'group flex w-full flex-col items-start gap-2 rounded-lg border border-edge bg-panel p-3 text-left transition-colors hover:border-info/60 hover:bg-raised focus-visible:ring-2 focus-visible:ring-info focus-visible:outline-none'

/**
 * Where a roster's units start: on the board, or in reserves or a transport, which are tabs of one plan as each decides what is left for
 * the other. The board reopens on the layout the roster was last planned on, with its plan there.
 */
export function PlanDeploymentDialog({
  roster,
  priceFailed,
  disposition,
  dispositions,
  plans,
  starts,
  reserves,
  tab,
  onTab,
  onClose,
}: {
  roster: PlannedRoster
  priceFailed: boolean
  /** The disposition the roster plays as, where its detachments settle one. */
  disposition: string | null | undefined
  /** The dispositions its detachments allow, where they leave a choice. */
  dispositions: readonly string[] | undefined
  plans: DeploymentPlans
  /** Where each unit that starts off the board does, by its pick's place. */
  starts: ReadonlyMap<number, string>
  /** Null while it is still being read, and undefined for a reader who can't plan reserves, who then gets no tabs. */
  reserves: ReservesPlanProps | null | undefined
  tab: PlanTab
  onTab: (tab: PlanTab) => void
  onClose: () => void
}) {
  const settled = disposition ?? (dispositions?.length === 1 ? dispositions[0] : undefined)
  const [chosen, setStep] = useState<Step | null>(null)
  const { data } = useQuery(gameReferencesQuery())
  const loading = !data || !plans.ready
  const slow = useSlow(loading)
  const [openedOn] = useState(tab)
  // Its first step's size isn't known until then, and a dialog that opened at another would jump to it.
  const waiting = loading && !slow && openedOn === 'deployment'
  const tabbed = reserves !== undefined
  const onReserves = tabbed && tab === 'reserves'
  const wide = useMediaQuery(WIDE)
  // Kept here, as the board is drawn anew each time the player comes back to it.
  const [shade, setShade] = useState(true)
  // Held while the player looks at the reserves, or narrows the window, where a board never has the whole screen.
  const [wantsFull, setFull] = useState(false)
  // One opened as a sheet stays one on a tablet turned wide, and a sheet never fills the screen. Settled as the dialog itself opens.
  const sheet = useOpenedOnPhone(!waiting)
  const offersFull = wide && !sheet
  // Until the player picks, the planner opens where the roster was last planned, while that pairing still exists.
  const last = plans.ready && data ? plans.last() : null
  const lastPack = last && data ? data.packs.find((each) => each.id === last.packId) : undefined
  const reopens =
    last &&
    data &&
    lastPack &&
    // A reference update can drop the pairing from its pack while both dispositions stay.
    matchupMission(lastPack, last.you, last.opponent) &&
    [last.you, last.opponent].every((id) => data.dispositions.some((each) => each.id === id)) &&
    (!dispositions?.length || dispositions.includes(last.you)) &&
    // The last layout was planned as a disposition; once the roster settles on another, the pairings start from that.
    (!settled || last.you === settled)
  const step: Step = chosen ?? (reopens ? last : { you: settled })
  const terrain = useQuery({
    ...terrainReferencesQuery(terrainMatchupIds(step.you && step.opponent ? [step.you, step.opponent] : [])),
    enabled: Boolean(step.you && step.opponent),
  })
  const nameOf = (id: string | undefined) => data?.dispositions.find((each) => each.id === id)?.name ?? ''
  const pack = data?.packs.find((each) => each.id === step.packId)
  const mission = pack && step.you && step.opponent ? matchupMission(pack, step.you, step.opponent) : undefined
  const layouts = terrain.data?.layouts ?? []
  const layoutAt = layouts.findIndex((each) => each.id === step.layoutId)
  const layout = layouts[layoutAt]
  const deploymentOf = (each: TerrainLayout) => data?.deployments.find((entry) => entry.id === each.deploymentId)
  const back = step.layoutId
    ? () => setStep({ ...step, layoutId: undefined })
    : step.opponent
      ? () => setStep({ you: step.you })
      : step.you && !settled
        ? () => setStep({})
        : null

  const backButton = back ? (
    <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Back" onClick={back}>
      <ChevronLeft aria-hidden />
    </Button>
  ) : null

  let title = 'Plan deployment'
  let description = 'Choose the force disposition this roster plays as.'
  let body: ReactNode = null
  let fill = false
  let mapHeader: PlannerHeader | undefined
  let fullHeader: FullHeader | undefined
  // The disposition steps hold short cards, which a full-width dialog spreads too thin on a wide screen.
  let narrow = false
  // The lists start under the header's own rule rather than drawing a second one; cards and the board keep the padding.
  let flush = true
  if (loading) {
    narrow = true
    body = (
      <PageState
        className="min-h-64"
        headingLevel={2}
        loading
        title="Loading missions"
        explanation="The pairings will be available shortly."
        icon={MapPinned}
      />
    )
  } else if (!step.you) {
    narrow = true
    body = (
      <div className="phone-bleed divide-y divide-edge border-b border-edge">
        {(dispositions?.length ? data.dispositions.filter((each) => dispositions.includes(each.id)) : data.dispositions).map((each) => (
          <button key={each.id} type="button" className={MATCHUP_ROW} onClick={() => setStep({ you: each.id })}>
            <span className={`justify-self-start ${dispositionTag(each.id)}`}>{each.name}</span>
          </button>
        ))}
      </div>
    )
  } else if (!step.opponent || !step.packId) {
    description = `As ${nameOf(step.you)}, pick who you face.`
    narrow = true
    flush = false
    body = dispositionMatchups(data, step.you).map(({ pack: each, matchups }) => (
      <section key={each.id} className="@container space-y-2">
        {data.packs.length > 1 ? <h3 className="eyebrow pt-3 text-dim">{each.name}</h3> : null}
        <div className="grid gap-2 @xl:grid-cols-2 @4xl:grid-cols-5">
          {matchups.map(({ opponent, mission: found }) => (
            <button
              key={opponent.id}
              type="button"
              className={MATCHUP_CARD}
              onClick={() => setStep({ you: step.you, opponent: opponent.id, packId: each.id })}
            >
              <span className="flex w-full items-center gap-2">
                <span className={dispositionTag(opponent.id)}>vs {opponent.name}</span>
                <ChevronRight className="ml-auto size-4 shrink-0 text-dim transition-colors group-hover:text-info" aria-hidden />
              </span>
              <span className="font-semibold break-words text-bone">{found.name}</span>
            </button>
          ))}
        </div>
      </section>
    ))
  } else if (!layout) {
    title = `${nameOf(step.you)} vs ${nameOf(step.opponent)}`
    description = mission ? `${mission.name} · choose a terrain layout.` : 'Choose a terrain layout.'
    // A plan it reopens on takes the board's size while its layout loads.
    fill = Boolean(step.layoutId) && terrain.isPending
    body = terrain.isPending ? (
      <PageState
        className="min-h-64"
        headingLevel={2}
        loading
        title="Loading terrain layouts"
        explanation="Layouts for this mission will be available shortly."
        icon={MapPinned}
      />
    ) : terrain.isError ? (
      <PageState
        className="min-h-64"
        headingLevel={2}
        title="Terrain layouts unavailable"
        explanation="The layouts could not be loaded. Try again shortly."
        icon={MapPinned}
      />
    ) : layouts.length ? (
      <div className="phone-bleed grid gap-x-6 sm:grid-cols-3">
        {layouts.map((each, index) => {
          const deployment = deploymentOf(each)
          const label = terrainLayoutLabel(each.variant, index)
          const shown = deployment?.name ?? each.description ?? each.name
          return (
            <button
              key={each.id}
              type="button"
              className={TERRAIN_LAYOUT_TILE}
              aria-label={`Plan on terrain layout ${label}: ${shown}`}
              onClick={() => setStep({ ...step, layoutId: each.id })}
            >
              <TerrainLayoutFace
                layout={each}
                deployment={deployment}
                templates={terrain.data?.templates ?? []}
                label={label}
                description={shown}
              />
            </button>
          )
        })}
      </div>
    ) : (
      <PageState
        headingLevel={2}
        title="No layouts available"
        explanation="No terrain layout is available for this matchup."
        icon={MapPinned}
      />
    )
  } else {
    const deployment = deploymentOf(layout)
    // Named as its tile on the layout step names it, and the pairing in the order that step's title gives it.
    title = `Layout ${terrainLayoutLabel(layout.variant, layoutAt)} · ${deployment?.name ?? layout.description ?? layout.name}`
    description = [`${nameOf(step.you)} vs ${nameOf(step.opponent)}`, mission?.name].filter(Boolean).join(' · ')
    fill = Boolean(deployment?.zones.length)
    // The board needs the whole of a small screen, so its header is one line, without the tabs.
    if (!wide && fill)
      mapHeader = (parts) => (
        <DialogHeader className="flex-row items-center gap-1 py-0 pr-[max(--spacing(3),calc(var(--dialog-actions)-1rem))] pl-0">
          <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Back" onClick={back ?? undefined}>
            <ChevronLeft aria-hidden />
          </Button>
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-base">{title}</DialogTitle>
            <DialogDescription className="truncate text-xs">{description}</DialogDescription>
          </div>
          {parts ? (
            <span className="readout shrink-0 text-sm text-dim">
              <span aria-hidden>{parts.detail.short}</span>
              <span className="sr-only">{parts.detail.full}</span>
            </span>
          ) : null}
        </DialogHeader>
      )
    if (wantsFull && offersFull && fill)
      fullHeader = (measureRow) => (
        <DialogHeader className="flex-row items-center gap-x-6 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {backButton}
            <div className="min-w-0">
              <DialogTitle className="truncate text-base">{title}</DialogTitle>
              <DialogDescription className="truncate text-xs">{description}</DialogDescription>
            </div>
          </div>
          {measureRow}
        </DialogHeader>
      )
    body = (
      <PlanBoard
        key={layout.id}
        planned={{ packId: step.packId, you: step.you, opponent: step.opponent, layoutId: layout.id }}
        layout={layout}
        deployment={deployment}
        templates={terrain.data?.templates ?? NO_TEMPLATES}
        roster={roster}
        priceFailed={priceFailed}
        plans={plans}
        header={mapHeader}
        fullHeader={fullHeader}
        starts={starts}
        onReserves={tabbed ? () => onTab('reserves') : undefined}
        shade={shade}
        onShade={setShade}
      />
    )
  }

  const full = Boolean(fullHeader) && !onReserves
  const onMap = (Boolean(mapHeader) || full) && !onReserves
  if (waiting) return null
  const deployment = fill && layout ? body : <DialogBody className={layout || !flush ? undefined : 'pt-0'}>{body}</DialogBody>
  return (
    <Dialog
      sheet="tall"
      open
      onBack={full ? () => setFull(false) : undefined}
      onOpenChange={(next, details) => {
        if (next) return
        // Esc and Back leave the full screen first, as they would a dialog over this one.
        if (full && details.reason === 'escape-key') {
          details.cancel()
          setFull(false)
        } else onClose()
      }}
    >
      {/* Only the board needs the whole height. Its top holds still, so a shorter step never moves the tabs from under the pointer. */}
      <DialogContent
        size={full ? 'full' : narrow && !tabbed ? 'md' : 'lg'}
        fill={fill && !onReserves && !full}
        hung={tabbed && !full}
        actions={
          offersFull && fill && !onReserves ? (
            <Button variant="ghost" size="icon-sm" aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={() => setFull(!full)}>
              {full ? <Minimize /> : <Maximize />}
            </Button>
          ) : undefined
        }
      >
        {onMap ? null : (
          <DialogHeader className={cn('flex-row items-center gap-2', tabbed && 'border-b-0 pb-1')}>
            {onReserves ? null : backButton}
            <div className="min-w-0 space-y-1.5">
              <DialogTitle>{onReserves ? RESERVES_PLAN.title : title}</DialogTitle>
              <DialogDescription>{onReserves ? RESERVES_PLAN.description : description}</DialogDescription>
            </div>
          </DialogHeader>
        )}
        {tabbed ? (
          <Tabs value={tab} onValueChange={(next) => onTab(next as PlanTab)} className="flex min-h-0 flex-1 flex-col gap-0">
            {onMap ? null : (
              <PageTabsList
                bleed={false}
                tabs={[
                  { value: 'reserves', label: 'Reserves' },
                  { value: 'deployment', label: 'Deployment' },
                ]}
                aria-label="Reserves and deployment"
              />
            )}
            <TabsContent value="reserves" className={PANEL}>
              {reserves ? (
                <ReservesPlan {...reserves} />
              ) : (
                <DialogBody>
                  <PageState
                    className="min-h-64"
                    headingLevel={2}
                    loading
                    title="Loading reserves"
                    explanation="Your units will be available shortly."
                    icon={Hourglass}
                  />
                </DialogBody>
              )}
            </TabsContent>
            <TabsContent value="deployment" className={PANEL}>
              {deployment}
            </TabsContent>
          </Tabs>
        ) : (
          deployment
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Whether something has been loading long enough that the player should see it is. */
function useSlow(loading: boolean) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!loading) return
    const timer = setTimeout(() => setSlow(true), 500)
    return () => clearTimeout(timer)
  }, [loading])
  return slow
}

/** Opens with the roster's plan on this layout, showing placements only while the board draws the battlefield they were placed on. */
function PlanBoard(props: PlanBoardProps) {
  const { planned, plans, roster } = props
  const kept = plans.plan(planned)
  const [apart, setApart] = useState(false)
  const saved = useSavedPlan(plans.rosterId, plannedLayoutKey(planned), !kept)
  const { drawn, known } = useDrawnBattlefield(props.layout, props.deployment, props.templates)
  if (saved.failed && !kept && !apart)
    return (
      <>
        {props.fullHeader?.(null) ?? props.header?.()}
        <PageState
          className="min-h-64"
          headingLevel={2}
          title="Your plan couldn’t be loaded"
          explanation="Check your connection and try again."
          icon={MapPinned}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={saved.retry}>Try again</Button>
              <Button variant="outline" onClick={() => setApart(true)}>
                Plan without saving
              </Button>
            </div>
          }
        />
      </>
    )
  // Waits until its battlefield is known so placements never show on another, while refreshed geometry leaves the open board up.
  if ((!saved.ready && !apart) || ((kept || saved.plan) && !known))
    return (
      <>
        {props.fullHeader?.(null) ?? props.header?.()}
        <PageState
          className="min-h-64"
          headingLevel={2}
          loading
          title="Opening your plan"
          explanation="Your plan for this layout will be on the board shortly."
          icon={MapPinned}
        />
      </>
    )
  const placed = saved.plan ? plannedPlacements(saved.plan, drawn) : undefined
  const { battlefield = null, ...placements } = placed ?? {}
  const initial = kept ?? {
    plan:
      saved.plan && placed
        ? {
            ...placements,
            side: saved.plan.side,
            units: followUnits({ ...saved.plan.placements, units: placed.units }, unitIdentities(roster.picks)),
          }
        : undefined,
    battlefield,
    apart,
  }
  return <PlannedBoard {...props} initial={initial} worked={Boolean(kept)} drawn={drawn} saved={saved.plan} />
}

type FullHeader = NonNullable<ComponentProps<typeof DeploymentPlanner>['fullHeader']>

type PlanBoardProps = {
  planned: PlannedLayout
  layout: TerrainLayout
  deployment: Deployment | undefined
  templates: TerrainTemplate[]
  roster: PlannedRoster
  priceFailed: boolean
  plans: DeploymentPlans
  starts: ReadonlyMap<number, string>
  onReserves: (() => void) | undefined
  shade: boolean
  onShade: (shade: boolean) => void
  header: PlannerHeader | undefined
  fullHeader: FullHeader | undefined
}

function PlannedBoard({
  planned,
  layout,
  deployment,
  templates,
  roster,
  priceFailed,
  plans,
  starts,
  onReserves,
  shade,
  onShade,
  header,
  fullHeader,
  initial,
  worked: workedBefore,
  drawn,
  saved,
}: PlanBoardProps & {
  initial: Omit<KeptBoard, 'plan'> & { plan: DeploymentPlan | undefined }
  worked: boolean
  drawn: string | undefined
  /** The plan it opened with, where it was read. */
  saved: SavedPlan | null
}) {
  // The bases fill the board, so measurements start off.
  const measures = useMeasurements([])
  // A narrow screen has no switches for them.
  const measured = header ? [] : measures.show
  const units = useRosterBases(roster)
  const zones = deployment?.zones ?? []
  const { plan, worked, edit, hidden, setPlan } = useBoardPlan(
    plans,
    planned,
    () => ({ ...initial, plan: initial.plan ?? { side: zones[0]?.player ?? '', units: [] } }),
    workedBefore,
    drawn,
  )
  const { autosave, rosterId } = plans
  const layoutId = plannedLayoutKey(planned)
  const lineup = useMemo(() => unitIdentities(roster.picks), [roster.picks])
  const saves = Boolean(rosterId) && !initial.apart
  // A hidden board shows none of its placements, so it has nothing to save over them until the player places a unit.
  useEffect(() => {
    if (!rosterId || !saves || !edit || hidden || !drawn) return
    const placed = plan.units.filter((unit) => unit.pick < lineup.length)
    const placements = { units: placed, circles: plan.circles ?? [], added: plan.added ?? [], lineup }
    autosave.save({ rosterId, layoutId, layoutFingerprint: drawn, side: plan.side, placements }, edit)
  }, [autosave, rosterId, saves, edit, hidden, drawn, lineup, layoutId, plan])
  useEffect(() => autosave.flush, [autosave])
  const saving = useSyncExternalStore(
    useCallback(
      (changed: () => void) => (rosterId ? autosave.subscribe(rosterId, layoutId, changed) : () => {}),
      [autosave, rosterId, layoutId],
    ),
    () => (rosterId ? autosave.state(rosterId, layoutId) : undefined),
    () => undefined,
  )
  const failure = saving?.status === 'failed' ? saving.message : null
  const board = (overlay?: ReactNode, fit = false) => (
    <TerrainBoard
      layout={layout}
      deployment={deployment}
      templates={templates}
      className={fit ? 'size-full rounded-none border-0' : 'mx-auto w-full max-w-5xl'}
      detailed
      show={measured}
      overlay={overlay}
      bare={fit}
      sideways={Boolean(fullHeader)}
    />
  )
  const addUnit: ComponentProps<typeof DeploymentPlanner>['addUnit'] = (onAdd) => <AddPlanUnit roster={roster} onAdd={onAdd} />
  if (!zones.length)
    return (
      <>
        <p className="text-sm text-dim">This layout has no deployment zones to place the roster in.</p>
        <div>{board()}</div>
        <TerrainKey layout={layout} deployment={deployment} show={measures.show} />
      </>
    )
  return (
    <DeploymentPlanner
      zones={zones}
      boardSize={layout.geometry?.board}
      footprints={layout.geometry?.areas.map((area) => area.points) ?? []}
      geometry={layout.geometry ?? null}
      board={board}
      measureRow={<MeasureToggles layout={layout} deployment={deployment} measures={measures} />}
      legend={
        <>
          <TerrainKey layout={layout} deployment={deployment} show={measured} />
          {(header || fullHeader) && layout.publisherUrl ? <p className="text-sm text-dim">{TRACED_NOTE}</p> : null}
        </>
      }
      keyLine={<TerrainKeyLine layout={layout} deployment={deployment} />}
      units={units}
      starts={starts}
      onReserves={onReserves}
      shade={shade}
      onShade={onShade}
      header={header}
      fullHeader={fullHeader}
      planNote={
        saves && failure ? (
          <div role="alert" className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-discarded">{failure}</p>
            <Button variant="outline" className="shrink-0" onClick={autosave.retry}>
              Try again
            </Button>
          </div>
        ) : (
          boardNote({ apart: initial.apart, hidden, worked, saved })
        )
      }
      failed={priceFailed}
      plan={plan}
      onPlan={setPlan}
      addUnit={addUnit}
      planStatus={
        saves && (worked || saved) ? (
          <span className={cn('text-xs', failure ? 'text-discarded' : 'text-dim')}>
            {failure ? 'Not saved' : worked && saving?.status !== 'saved' ? 'Saving…' : 'Saved'}
          </span>
        ) : null
      }
    />
  )
}

/** What a player has to know about the plan on the board before they work on it. */
function boardNote({ apart, hidden, worked, saved }: { apart: boolean; hidden: boolean; worked: boolean; saved: SavedPlan | null }) {
  const opened = worked ? null : saved
  if (apart) return 'Your saved plan couldn’t be loaded, so changes here aren’t saved.'
  // The server says the plan is on the layout it serves now, so the copy drawn here is the older one.
  if (hidden && opened?.layoutChanged === false) return 'Your plan is on a newer copy of this layout, and comes back once that loads.'
  if (hidden || (opened?.layoutChanged && !nothingPlaced(opened.placements)))
    return 'This layout was updated since you planned it. Place your units again.'
  // A plan that holds its roster's lineup follows it; an older one goes by its units' places.
  if (opened?.unitsChanged && opened.placements.units.length && !opened.placements.lineup)
    return 'This roster changed since you planned it. Check where each unit stands.'
  return null
}
