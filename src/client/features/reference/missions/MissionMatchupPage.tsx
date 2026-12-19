import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Fragment } from 'react'
import { MapPinned, Maximize2 } from 'lucide-react'
import { BackLink } from '../BackLink'
import { Dialog, DialogTrigger } from '../../../components/Dialog'
import { MissionCardReference } from '../../../components/MissionCardReference'
import { TerrainBoard } from './TerrainBoard'
import { TerrainLayoutDialogContent } from './TerrainLayoutDialogContent'
import { PageState } from '../../../components/PageState'
import { type TerrainGeometry, type TerrainPiece, type TerrainTemplate } from './terrainGeometry'
import { dispositionTag } from '../../../components/rosterSetup'
import { gameReferencesQuery, terrainMatchupIds, terrainReferencesQuery } from '../../../queries'
import { PageContent, PageHeader } from '../../../components/Page'
import { buttonClass } from '../../../components/buttonClass'
import { matchupMission } from '../../../../shared/gameReferences'
import { SectionHeading } from '../../../components/SectionHeading'

export function MissionMatchupPage({ packId, you, opponent }: { packId: string; you: string; opponent: string }) {
  const { data } = useQuery(gameReferencesQuery())
  const terrainQuery = useQuery(terrainReferencesQuery(terrainMatchupIds([you, opponent])))
  const terrain = terrainQuery.data
  const pack = data?.packs.find((entry) => entry.id === packId)
  const yours = pack && matchupMission(pack, you, opponent)
  const theirs = pack && matchupMission(pack, opponent, you)
  const yourDisposition = data?.dispositions.find((entry) => entry.id === you)
  const opponentDisposition = data?.dispositions.find((entry) => entry.id === opponent)
  const layouts = terrain?.layouts ?? []
  if (!data || !pack || !yours || !theirs || !yourDisposition || !opponentDisposition) return null
  const sides = [
    { seat: 'yours', mission: yours, disposition: yourDisposition },
    { seat: 'theirs', mission: theirs, disposition: opponentDisposition },
  ]

  return (
    <main className="w-full">
      <PageHeader
        title={`${yourDisposition.name} vs ${opponentDisposition.name}`}
        actions={
          <Link to="/rosters/new" search={{ reference: 'mission-matchup' }} className={buttonClass()}>
            Build a roster
          </Link>
        }
      >
        {/*
         * On a phone the strip runs to the screen's edges, by the band's own gutter, and sits on the band's bottom rule
         * rather than drawing a second one just above it.
         */}
        <div className="phone-bleed grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch divide-x divide-edge border-y border-edge [--gutter:--spacing(3)] max-sm:-mb-5 max-sm:border-b-0">
          {sides.map((side, at) => (
            <Fragment key={side.seat}>
              {at ? <span className="grid place-items-center px-3 text-sm text-faint">vs</span> : null}
              <a
                href={`#mission-${side.mission.id}`}
                className={`flex min-h-16 min-w-0 flex-col justify-center gap-1.5 px-3 py-2 transition-colors hover:bg-raised max-sm:first:pl-(--phone-bleed) max-sm:last:pr-(--phone-bleed) sm:px-4 ${at ? 'items-end text-right' : 'items-start text-left'}`}
              >
                <DispositionBadge disposition={side.disposition} />
                <span className="leading-tight font-semibold break-words text-bone sm:text-lg">{side.mission.name}</span>
              </a>
            </Fragment>
          ))}
        </div>
      </PageHeader>
      <PageContent className="space-y-6">
        <BackLink to="/missions/$packId" params={{ packId }}>
          {pack.name}
        </BackLink>
        {/*
         * Each side's actions sit in its own column under its own scoring: a matchup's two
         * missions can ask for the same action, and an action shown under the wrong side is
         * worse than one a player has to look across the page for.
         */}
        <div className="grid items-start gap-6 md:grid-cols-2">
          {sides.map((side) => (
            <section key={side.seat} id={`mission-${side.mission.id}`} className="scroll-mt-header space-y-3">
              {/* The heading stays a direct child, so the section that holds its id is its parent. */}
              <DispositionBadge disposition={side.disposition} />
              <h2 className="rubric">{side.mission.name}</h2>
              {side.mission.card ? <MissionCardReference card={side.mission.card} /> : null}
            </section>
          ))}
        </div>

        <section>
          <SectionHeading
            title="Terrain layouts"
            detail={
              <span className="readout" aria-label={terrainQuery.isPending ? 'Loading terrain layout count' : undefined}>
                {terrainQuery.isPending ? '…' : terrainQuery.isError ? '—' : layouts.length}
              </span>
            }
          />
          {terrainQuery.isPending ? (
            <PageState
              className="mt-3 min-h-64"
              headingLevel={2}
              loading
              title="Loading terrain layouts"
              explanation="Layouts for this mission will be available shortly."
              icon={MapPinned}
            />
          ) : terrainQuery.isError ? (
            <PageState
              className="mt-3 min-h-64"
              headingLevel={2}
              title="Terrain layouts unavailable"
              explanation="The layouts could not be loaded. Try again shortly."
              icon={MapPinned}
            />
          ) : layouts.length ? (
            <div className="phone-bleed grid gap-x-6 border-t border-edge sm:grid-cols-3">
              {layouts.map((layout, index) => (
                <TerrainLayout
                  key={layout.id}
                  layout={layout}
                  deployment={data.deployments.find((entry) => entry.id === layout.deploymentId)}
                  templates={terrain?.templates ?? []}
                  label={String.fromCharCode(65 + index)}
                />
              ))}
            </div>
          ) : (
            <PageState
              className="mt-3"
              headingLevel={2}
              title="No layouts available"
              explanation="No terrain layout is available for this matchup."
              icon={MapPinned}
            />
          )}
        </section>
      </PageContent>
    </main>
  )
}

function DispositionBadge({ disposition }: { disposition: { id: string; name: string } }) {
  return (
    <span data-disposition={disposition.id} className={dispositionTag(disposition.id)}>
      {disposition.name}
    </span>
  )
}

type LayoutTile = {
  layout: {
    id: string
    name: string
    description: string | null
    pieces: TerrainPiece[]
    geometry: TerrainGeometry | null
  }
  templates: TerrainTemplate[]
  deployment?: {
    id: string
    name: string
    zones: { player: string; name: string; colour: string; points: { x: number; y: number }[] }[]
    objectives: { x: number; y: number }[]
  }
  label: string
}

/** A layout's tile: a button that opens it full size, here and in the roster's deployment planner. */
export const TERRAIN_LAYOUT_TILE =
  'group flex h-full w-full flex-col border-b border-edge bleed-px-0 py-3 text-left focus-visible:ring-2 focus-visible:ring-info focus-visible:outline-none'

/** What a layout's tile shows: its letter, its deployment and the board at a glance. */
export function TerrainLayoutFace({ layout, deployment, templates, label, description }: LayoutTile & { description: string }) {
  return (
    <>
      <span className="flex items-center gap-2">
        <span className="figure text-lg">{label} </span>
        <span className="min-w-0 flex-1 truncate text-sm text-dim transition-colors group-hover:text-bone">{description}</span>
        <Maximize2 className="size-4 shrink-0 text-dim transition-colors group-hover:text-info" aria-hidden />
      </span>
      <TerrainBoard layout={layout} deployment={deployment} templates={templates} className="mt-2 w-full" />
    </>
  )
}

function TerrainLayout({ layout, deployment, templates, label }: LayoutTile) {
  const description = deployment?.name ?? layout.description ?? layout.name

  return (
    <div id={`terrain-${layout.id}`} className="h-full scroll-mt-header">
      {deployment ? <span id={`deployment-${deployment.id}`} className="block scroll-mt-header" /> : null}
      <Dialog>
        <DialogTrigger
          render={<button type="button" className={TERRAIN_LAYOUT_TILE} aria-label={`Enlarge terrain layout ${label}: ${description}`} />}
        >
          <TerrainLayoutFace layout={layout} deployment={deployment} templates={templates} label={label} description={description} />
        </DialogTrigger>
        <TerrainLayoutDialogContent
          title={`Layout ${label} · ${layout.name}`}
          description={description}
          layout={layout}
          deployment={deployment}
          templates={templates}
        />
      </Dialog>
    </div>
  )
}
