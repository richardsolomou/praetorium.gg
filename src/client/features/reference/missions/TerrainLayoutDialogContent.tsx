import { Eye, Maximize, MoveRight, Square, SquareCheck } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../../components/Dialog'
import { measurementColours, type MeasurementSource, TerrainBoard, TRACED_NOTE } from './TerrainBoard'
import { useScrollEdges } from '../../../scrollEdges'
import { BoardZoom, type BoardTouch } from './BoardZoom'
import {
  deploymentObjectiveMarkers,
  isWorkedOut,
  publishedMeasurements,
  terrainAreaJoins,
  type TerrainGeometry,
  type TerrainPiece,
  type TerrainTemplate,
} from './terrainGeometry'

const sources: string[] = ['terrain', 'lines', 'mat', 'published'] satisfies MeasurementSource[]

const sourceNames: Record<MeasurementSource, string> = {
  terrain: 'Other terrain',
  lines: 'Deployment lines',
  mat: 'Mat ruler',
  published: 'Published distances',
}

/** Nothing on the board moves, so a drag only looks around it. */
const LOOK_ONLY: BoardTouch = { drag: () => null, undo: () => {}, tap: () => {} }

const pressed = 'data-[pressed]:bg-bone/10 data-[pressed]:text-bone'

type Props = {
  title: string
  description: string
  layout: {
    name: string
    pieces: TerrainPiece[]
    geometry: TerrainGeometry | null
    publisherObjectiveUrl?: string
    publisherTerrainUrl?: string
    publisherUrl?: string
  }
  deployment?: {
    name: string
    zones: { player: string; name: string; colour: string; points: { x: number; y: number }[] }[]
    attackerTerritory?: { x: number; y: number }[] | null
    objectives: { x: number; y: number }[]
  }
  templates: TerrainTemplate[]
  ariaLabel?: string
}

export function TerrainLayoutDialogContent(props: Props) {
  const { title, description, layout, deployment, templates, ariaLabel } = props
  const measures = useMeasurements(['published'])
  return (
    <DialogContent size="lg" actions={<FullScreenLayout {...props} measures={measures} />}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        {/* A grid row sizes a bare svg shorter than it draws, so the legend below would overlap the board's bottom edge. */}
        <div>
          <BoardZoom bar={<MeasureToggles layout={layout} deployment={deployment} measures={measures} />}>
            <TerrainBoard
              layout={layout}
              deployment={deployment}
              templates={templates}
              className="mx-auto w-full max-w-5xl"
              detailed
              show={measures.show}
              ariaLabel={ariaLabel}
              bare
            />
          </BoardZoom>
          {layout.publisherUrl ? <p className="mt-2 text-sm text-dim">{TRACED_NOTE}</p> : null}
        </div>
        <TerrainKey layout={layout} deployment={deployment} show={measures.show} />
      </DialogBody>
    </DialogContent>
  )
}

/**
 * The whole board at once, as large as the window holds it: it is taller than it is wide, so the dialog beneath scrolls it on a wide
 * screen. It stays upright there too, so its words do. A narrower window leaves the measurements to that dialog and gives the board the room.
 */
function FullScreenLayout({ title, description, layout, deployment, templates, ariaLabel, measures }: Props & { measures: Measures }) {
  return (
    <Dialog sheet={false}>
      <DialogTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Full screen" />}>
        <Maximize />
      </DialogTrigger>
      <DialogContent size="full">
        <DialogHeader className="flex-row items-center gap-x-6 py-2">
          <div className="min-w-0">
            <DialogTitle className="truncate text-base">{title}</DialogTitle>
            <DialogDescription className="truncate text-xs">{description}</DialogDescription>
          </div>
          <div className="shrink-0 max-lg:hidden">
            <MeasureToggles layout={layout} deployment={deployment} measures={measures} />
          </div>
        </DialogHeader>
        <div className="flex min-h-0 flex-1">
          <BoardZoom touch={LOOK_ONLY} zoomButtons>
            <TerrainBoard
              layout={layout}
              deployment={deployment}
              templates={templates}
              className="size-full rounded-none border-0"
              detailed
              show={measures.show}
              ariaLabel={ariaLabel}
              bare
            />
          </BoardZoom>
          <DialogBody className="w-80 flex-none border-l border-edge max-lg:hidden">
            <TerrainKey layout={layout} deployment={deployment} show={measures.show} />
            {layout.publisherUrl ? <p className="text-sm text-dim">{TRACED_NOTE}</p> : null}
          </DialogBody>
        </div>
        <div className="shrink-0 border-t border-edge lg:hidden">
          <TerrainKeyLine layout={layout} deployment={deployment} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

type Measures = ReturnType<typeof useMeasurements>
type Shown = { layout: Props['layout']; deployment?: Props['deployment'] }

export function useMeasurements(initial: MeasurementSource[]) {
  const [show, setShow] = useState(initial)
  const change = (value: readonly string[]) => {
    const shown = value.filter((source): source is MeasurementSource => sources.includes(source))
    posthog.capture('terrain_measurements_changed', { shown })
    setShow(shown)
  }
  return { show, change }
}

/** The measurements a layout offers: deployment lines only where it has zones to measure from. */
const offeredFor = (deployment: Shown['deployment']) =>
  (sources as MeasurementSource[]).filter((source) => source !== 'lines' || deployment?.zones.length)

export function MeasureToggles({ layout, deployment, measures: { show, change } }: Shown & { measures: Measures }) {
  if (!layout.geometry) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-xs text-dim">Measure to</span>
      <ToggleGroup
        multiple
        value={show}
        onValueChange={change}
        variant="outline"
        size="sm"
        className="flex-wrap"
        aria-label="Measurements to show"
      >
        {offeredFor(deployment).map((source) => (
          <ToggleGroupItem key={source} value={source} className={cn(pressed, measurementColours[source].border)}>
            <Tick source={source} show={show} />
            {sourceNames[source]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

/** The key's marks in short words on one line, which scrolls sideways where it doesn't fit. */
export function TerrainKeyLine({ layout, deployment }: Shown) {
  const { geometry } = layout
  const objectives =
    geometry?.areas.some((area) => area.objective) || deploymentObjectiveMarkers(geometry, deployment?.objectives ?? []).length > 0
  const { ref, style } = useScrollEdges<HTMLUListElement>('x')
  return (
    <ul
      ref={ref}
      style={style}
      aria-label="Key"
      className="no-scrollbar flex h-8 shrink-0 items-center gap-x-4 overflow-x-auto px-3 text-xs whitespace-nowrap text-dim [&>li]:flex [&>li]:items-center [&>li]:gap-1.5"
    >
      <li>
        <span className="h-1 w-4 bg-achieved" /> Dense
      </li>
      <li>
        <span className="h-1 w-4 bg-discarded" /> Light
      </li>
      <li>
        <span className="size-3 border border-parchment bg-raised" /> Terrain
      </li>
      {objectives ? (
        <li>
          <span className="size-3 rounded-full border border-bone bg-void" /> Objective
        </li>
      ) : null}
      {geometry && terrainAreaJoins(geometry).length ? (
        <li>
          <Eye className="size-3 text-bone" aria-hidden /> Joined terrain
        </li>
      ) : null}
      <li>Grid 1″</li>
    </ul>
  )
}

export function TerrainKey({ layout, deployment, show }: Shown & { show: MeasurementSource[] }) {
  const terrainObjectives = layout.geometry?.areas.some((area) => area.objective) ?? false
  const deploymentObjectives = deploymentObjectiveMarkers(layout.geometry, deployment?.objectives ?? [])
  const objectiveTerrain = terrainObjectives || deploymentObjectives.some((objective) => objective.kind === 'terrain')
  const objectiveMarkers = deploymentObjectives.some((objective) => objective.kind !== 'terrain')
  const measurements = layout.geometry ? publishedMeasurements(layout.geometry) : []
  const joinedFootprints = layout.geometry ? terrainAreaJoins(layout.geometry).length > 0 : false
  const placing = show.includes('terrain') || show.includes('lines')
  return (
    <>
      <div className="phone-bleed flex flex-wrap gap-x-5 gap-y-2 border-y border-edge bleed-px-0 py-2 text-xs text-dim">
        <span className="flex items-center gap-2">
          <span className="size-3 border border-parchment bg-raised" /> Terrain area footprint
        </span>
        {joinedFootprints ? (
          <span className="flex items-center gap-2">
            <Eye className="size-3 text-bone" aria-hidden /> Footprints joined into one terrain area
          </span>
        ) : null}
        <span className="flex items-center gap-2">
          <span className="flex size-3 overflow-hidden border border-edge">
            <span className="w-1/2 bg-side-a/60" />
            <span className="w-1/2 bg-side-b/60" />
          </span>
          Deployment zones
        </span>
        {deployment?.attackerTerritory ? (
          <span className="flex items-center gap-2">
            <span className="flex size-3 overflow-hidden border border-edge">
              <span className="w-1/2 bg-side-a/30" />
              <span className="w-1/2 bg-side-b/30" />
            </span>
            Territories
          </span>
        ) : null}
        <span className="flex items-center gap-2">
          <span className="h-1 w-4 bg-achieved" /> Dense terrain
        </span>
        <span className="flex items-center gap-2">
          <span className="h-1 w-4 bg-discarded" /> Light terrain
        </span>
        {objectiveTerrain ? (
          <span className="flex items-center gap-2">
            <span className="size-3 rounded-full border border-bone bg-void" /> Objective terrain
          </span>
        ) : null}
        {objectiveMarkers ? (
          <span className="flex items-center gap-2">
            <span className="size-3 rounded-full border border-bone bg-void" />{' '}
            {layout.geometry ? '40 mm objective marker · outside terrain' : '40 mm objective marker'}
          </span>
        ) : null}
        {placing ? (
          <span className="flex items-center gap-2">
            <span className="flex size-3 items-center justify-center rounded-full border border-bone bg-void text-[0.5rem] font-bold text-bone">
              1
            </span>
            Placement order · distance from the numbered corner, nearest ½″
          </span>
        ) : null}
        {placing ? (
          <span className="flex items-center gap-2">
            <MoveRight aria-hidden className="size-3 text-measure-edges" /> Board edge distance · long ones read off the mat's edge ruler
          </span>
        ) : null}
        {show.includes('mat') ? (
          <span className="flex items-center gap-2">
            <span className="size-2 bg-measure-mat" /> Across from the left edge · up from the bottom edge
          </span>
        ) : null}
        {show.includes('published') &&
        measurements.some((measurement) => !measurement.approximate && (layout.publisherUrl || measurement.printed)) ? (
          <span className="flex items-center gap-2">
            <span className="h-px w-4 bg-measure-published" />
            {layout.publisherUrl ? 'Deployment depth' : 'Distance printed on the card'}
          </span>
        ) : null}
        {/* A card can leave a piece unmeasured; the distances worked out for it are not the card's. */}
        {show.includes('published') && measurements.some((measurement) => isWorkedOut(measurement, layout.publisherUrl)) ? (
          <span className="flex items-center gap-2">
            <span className="w-4 border-t border-dashed border-measure-published" /> Placement distance · nearest ⅛″
          </span>
        ) : null}
        {show.includes('published') && measurements.some((measurement) => measurement.approximate) ? (
          <span className="flex items-center gap-2">
            <span className="h-px w-4 bg-measure-published" /> ≈ Approximate placement · nearest ⅛″
          </span>
        ) : null}
        <span>
          {layout.geometry ? `${layout.geometry.board.width}″ × ${layout.geometry.board.height}″ board · ` : ''}
          Grid: 1″ · heavier line every 5″
        </span>
      </div>
      {placing ? (
        <p className="text-xs text-dim">
          Put the pieces down in numbered order. Measure square from the board edge or a line, or with a tape straight from the two marked
          corners of pieces already down to the numbered corner. A tilted piece has one more distance at a second corner to set its angle.
        </p>
      ) : null}
      {show.includes('mat') ? (
        <p className="text-xs text-dim">
          Read each pair off a mat with printed inch marks: find the first number along the bottom edge and the second up the left edge,
          then place the marked corner or objective where they cross.
        </p>
      ) : null}
      {show.includes('published') && layout.publisherUrl && measurements.some((measurement) => measurement.approximate) ? (
        <p className="text-xs text-dim">
          Measure to the marked wall corners and objective centres. Keep the ruin walls parallel to the board edges.
        </p>
      ) : null}
      {show.includes('published') &&
      !layout.publisherUrl &&
      // Printed card distances give square pieces three or more lines too, and number no corners.
      layout.geometry?.areas.some(
        (area) => area.measurements.length > 2 && !area.measurements.some((measurement) => measurement.printed),
      ) ? (
        <p className="text-xs text-dim">
          For tilted terrain, match the two distances at the first marked corner, then the distance at the second corner.
        </p>
      ) : null}
      {layout.publisherObjectiveUrl && layout.publisherTerrainUrl ? (
        <p className="flex flex-wrap gap-4 text-sm text-info">
          <a href={layout.publisherObjectiveUrl} target="_blank" rel="noopener noreferrer" className="underline">
            Publisher objective diagram
          </a>
          <a href={layout.publisherTerrainUrl} target="_blank" rel="noopener noreferrer" className="underline">
            Publisher terrain diagram
          </a>
        </p>
      ) : null}
    </>
  )
}

/** Ticked boxes take their option's colour on the board, so the toggles double as its key. */
function Tick({ source, show }: { source: MeasurementSource; show: MeasurementSource[] }) {
  return show.includes(source) ? (
    <SquareCheck className={measurementColours[source].text} aria-hidden />
  ) : (
    <Square className="text-dim" aria-hidden />
  )
}
