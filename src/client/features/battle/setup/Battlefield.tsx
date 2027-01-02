import { sameMissionId } from '../../../../core/legacyIds'
import { useQuery } from '@tanstack/react-query'
import { Check, Maximize2 } from 'lucide-react'
import { type ReactNode, useEffect, useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { isKotcLimit } from '../../../../core/battleFormat'
import { groupBy } from '../../../../core/collections'
import { terrainLayoutLabel } from '../../../../contracts/terrainReference'
import type { BattleView } from '../../../../core/battleView'
import { deploymentsQuery, terrainReferencesQuery } from '../../../queries'
import { battleMatchupIds } from '../battlefieldLayout'
import { CHOSEN, SelectRandom } from './chrome'
import { buttonClass } from '../../../components/buttonClass'
import { Dialog } from '../../../components/Dialog'
import { Problem } from '../../../components/Problem'
import { TerrainBoard } from '../../reference/missions/TerrainBoard'
import { TerrainLayoutDialogContent } from '../../reference/missions/TerrainLayoutDialogContent'
import type { SendCommand } from '../useCommand'

type Props = {
  view: BattleView
  send: SendCommand
  pending: boolean
  allowedIds?: string[]
  matchup?: string
  /** This table may play without a battlefield, so a cleared one stays cleared instead of the only layout coming back. */
  optional?: boolean
}

export function Battlefield({ view, send, pending, allowedIds, matchup, optional }: Props) {
  const [inspecting, setInspecting] = useState<string | null>(null)
  // The battle version whose fixed battlefield was already sent, so a failed attempt offers a retry instead of repeating.
  const [attemptedSeq, setAttemptedSeq] = useState<number | null>(null)
  const patternsQuery = useQuery(deploymentsQuery())
  const allPatterns = patternsQuery.data
  const kotc = isKotcLimit(view.settings.limit)
  const matchupIds = battleMatchupIds(view)
  const referencesQuery = useQuery(terrainReferencesQuery(matchupIds))
  const references = referencesQuery.data
  const fixedByOrganizer = view.battlefieldFixed
  const options =
    references?.layouts.flatMap((terrain) => {
      const deployment = allPatterns?.find((pattern) => pattern.id === terrain.deploymentId)
      if (fixedByOrganizer && terrain.id !== view.settings.terrainLayoutId) return []
      if (!deployment || (!kotc && allowedIds?.length && !allowedIds.includes(deployment.id))) return []
      return [{ terrain, deployment }]
    }) ?? []
  const available = options.filter((option) => option.terrain.geometry)
  const inspected = options.find((option) => option.terrain.id === inspecting)
  const updated = useUpdatedBattlefield(view)
  const updatedDeployment = updated && allPatterns?.find((pattern) => sameMissionId(pattern.id, updated.deploymentId))
  const singleColosseum = !optional && kotc && options.length === 1
  const fixed = singleColosseum ? available[0] : undefined
  const fixedTerrainId = fixed?.terrain.id
  const fixedPatternId = fixed?.deployment.id
  const fixedSelected =
    fixed && sameMissionId(view.settings.terrainLayoutId, fixed.terrain.id) && sameMissionId(view.deploymentId, fixed.deployment.id)

  useEffect(() => {
    if (!fixedTerrainId || !fixedPatternId || fixedSelected || pending || attemptedSeq === view.seq) return
    const seq = view.seq
    send({ kind: 'set-battlefield', patternId: fixedPatternId, terrainLayoutId: fixedTerrainId }, { complete: () => setAttemptedSeq(seq) })
  }, [attemptedSeq, fixedTerrainId, fixedPatternId, fixedSelected, pending, send, view.seq])

  if (!matchupIds.length) {
    // The step's hint already says the layouts wait on the Force Dispositions.
    if (view.players.some((player) => player.dispositionChoices.length > 1 && !player.disposition)) return null
    return <p className="text-sm text-dim">Both armies determine the three deployment and terrain layouts.</p>
  }
  const loading = patternsQuery.isPending || referencesQuery.isPending
  const failed = patternsQuery.isError || referencesQuery.isError

  return (
    <section>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-dim">
            {kotc ? 'King of the Colosseum battlefields' : matchup ? `Layouts for ${matchup}` : 'Deployment and terrain layout'}
          </p>
          {singleColosseum ? (
            <p className="mt-0.5 max-w-2xl text-sm text-dim">
              The Colosseum battlefield is fixed. Use the enlarged map to place its terrain and objectives.
            </p>
          ) : null}
        </div>
        {fixedByOrganizer ? <p className="text-sm text-dim">Your group set this battlefield.</p> : null}
        {!singleColosseum && !fixedByOrganizer ? (
          <SelectRandom
            options={available}
            disabled={pending}
            onSelect={(option) => send({ kind: 'set-battlefield', patternId: option.deployment.id, terrainLayoutId: option.terrain.id })}
          />
        ) : null}
      </div>
      {updated && updatedDeployment ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-discarded">
            This layout changed since it was chosen and now deploys on {updatedDeployment.name}. Choose it again to begin.
          </p>
          <Button
            size="sm"
            disabled={pending || !updated.geometry}
            onClick={() => send({ kind: 'set-battlefield', patternId: updatedDeployment.id, terrainLayoutId: updated.id })}
          >
            Use the updated layout
          </Button>
        </div>
      ) : null}
      {/* An unanswered request is not an empty pack, so the three cards are reserved until one of them is. */}
      {loading ? (
        <LayoutsLoading />
      ) : failed ? (
        <p className="mt-3 text-sm text-dim">Battlefield layouts are unavailable right now. Try again shortly.</p>
      ) : !options.length ? (
        <p className="mt-3 text-sm text-dim">No combined battlefield layouts match these armies and mission.</p>
      ) : (
        // Each matchup gets its own row, so the square Colosseums don't stretch to the height of the
        // portrait Combat Patrol boards.
        [...groupBy(options, (option) => option.terrain.matchupId).values()].map((row) => (
          <LayoutRow
            key={row[0]!.terrain.matchupId}
            centred={singleColosseum}
            layouts={row.map(({ terrain, deployment }, index) => {
              const selected = sameMissionId(view.settings.terrainLayoutId, terrain.id) && sameMissionId(view.deploymentId, deployment.id)
              // The Colosseum and Combat Patrol name their own battlefields, Combat Patrol's lettered already.
              const label = kotc ? null : terrainLayoutLabel(terrain.variant, index)
              const choosable = !singleColosseum && !fixedByOrganizer
              const enlarge = () => setInspecting(terrain.id)
              const enlargeLabel = singleColosseum
                ? 'Enlarge Colosseum battlefield'
                : label
                  ? `Enlarge terrain layout ${label}: ${deployment.name} battlefield with ${terrain.name}`
                  : `Enlarge ${deployment.name} battlefield`
              return {
                id: terrain.id,
                tab: `Layout ${terrainLayoutLabel(terrain.variant, index)}`,
                selected,
                card: (
                  <article
                    className={`relative flex h-full flex-col border bg-panel transition-colors ${singleColosseum ? 'w-full max-w-md border-edge' : selected ? CHOSEN : 'border-edge hover:border-info'}`}
                  >
                    {/* A third of a column cannot hold the exact geometry's measurements, so this draws the plain board and
                        enlarging it shows them. */}
                    <button
                      type="button"
                      className="group flex w-full flex-1 flex-col p-3 text-left focus-visible:ring-2 focus-visible:ring-info focus-visible:outline-none"
                      disabled={choosable && (!terrain.geometry || pending)}
                      aria-pressed={choosable ? selected : undefined}
                      aria-label={
                        choosable
                          ? `${selected ? 'Selected' : 'Select'} ${label ? `layout ${label}: ` : ''}${deployment.name}`
                          : enlargeLabel
                      }
                      onClick={() =>
                        choosable ? send({ kind: 'set-battlefield', patternId: deployment.id, terrainLayoutId: terrain.id }) : enlarge()
                      }
                    >
                      <span className={`flex min-h-8 items-center gap-2 ${choosable ? 'pr-9' : ''}`}>
                        {label ? <span className="figure text-lg">{label} </span> : null}
                        <span className="min-w-0 flex-1 truncate text-sm text-dim transition-colors group-hover:text-bone">
                          {singleColosseum ? 'View setup measurements' : deployment.name}
                        </span>
                        {choosable ? null : (
                          <Maximize2 className="size-4 shrink-0 text-dim transition-colors group-hover:text-info" aria-hidden />
                        )}
                      </span>
                      <TerrainBoard
                        layout={terrain}
                        deployment={deployment}
                        templates={references?.templates ?? []}
                        className="mt-2 w-full max-sm:order-2"
                        ariaLabel={
                          label ? `Layout ${label}: ${deployment.name} battlefield with ${terrain.name}` : `${deployment.name} battlefield`
                        }
                      />
                      {/* Above the map on a phone, where the map alone fills what is left of the screen. */}
                      {choosable ? (
                        <span
                          className={buttonClass({
                            variant: selected ? 'secondary' : 'outline',
                            className: 'mt-3 w-full max-sm:order-1 max-sm:mt-2',
                          })}
                        >
                          {selected ? <Check /> : null}
                          {selected ? 'Selected' : terrain.geometry ? 'Select' : 'Loading'}
                        </span>
                      ) : null}
                    </button>
                    {choosable ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="absolute top-3 right-2 text-dim"
                        aria-label={enlargeLabel}
                        onClick={enlarge}
                      >
                        <Maximize2 />
                      </Button>
                    ) : null}
                  </article>
                ),
              }
            })}
          />
        ))
      )}
      {fixed && !fixedSelected && !pending && attemptedSeq === view.seq ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => send({ kind: 'set-battlefield', patternId: fixed.deployment.id, terrainLayoutId: fixed.terrain.id })}
        >
          Retry battlefield setup
        </Button>
      ) : null}
      {options.some((option) => !option.terrain.geometry) ? (
        <Problem className="mt-2 text-xs">Terrain labels and measurements are still loading. Those layouts cannot be selected yet.</Problem>
      ) : null}
      <BattlefieldDialog option={inspected} templates={references?.templates ?? []} onClose={() => setInspecting(null)} />
    </section>
  )
}

/** A phone shows one of a row's layouts at a time, at a size it can be read, behind tabs; from `sm` they stand beside each other. */
function LayoutRow({ layouts, centred }: { layouts: { id: string; tab: string; selected: boolean; card: ReactNode }[]; centred: boolean }) {
  const [opened, setOpened] = useState<string | null>(null)
  const shown = (layouts.find(({ id }) => id === opened) ?? layouts.find(({ selected }) => selected) ?? layouts[0]!).id
  return (
    <>
      {layouts.length > 1 ? (
        <Tabs value={shown} onValueChange={setOpened} className="battle-focus-tabs mt-3 sm:hidden">
          <TabsList className="grid w-full auto-cols-fr grid-flow-col">
            {layouts.map(({ id, tab, selected }) => (
              <TabsTrigger key={id} value={id}>
                {tab}
                {selected ? <Check className="size-3.5" aria-label="Selected" /> : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : null}
      <div className={centred ? 'mt-3 flex justify-center' : 'mt-3 grid gap-3 sm:grid-cols-3'}>
        {layouts.map(({ id, card }) => (
          <div key={id} className={centred ? 'contents' : id === shown ? '' : 'max-sm:hidden'}>
            {card}
          </div>
        ))}
      </div>
    </>
  )
}

type DialogProps = ComponentProps<typeof TerrainLayoutDialogContent>
type LayoutOption = { terrain: DialogProps['layout']; deployment: NonNullable<DialogProps['deployment']> }

function BattlefieldDialog({
  option,
  templates,
  onClose,
}: {
  option: LayoutOption | undefined
  templates: DialogProps['templates']
  onClose: () => void
}) {
  return (
    <Dialog sheet="tall" open={Boolean(option)} onOpenChange={(open) => !open && onClose()}>
      {option ? (
        <TerrainLayoutDialogContent
          title={option.deployment.name}
          description={`${option.terrain.name} terrain and deployment zones.`}
          layout={option.terrain}
          deployment={option.deployment}
          templates={templates}
          ariaLabel={`${option.deployment.name} battlefield with ${option.terrain.name}`}
        />
      ) : null}
    </Dialog>
  )
}

/**
 * A published layout revision can pair the chosen layout with another deployment than the battle recorded,
 * and beginning checks the pair, so the table chooses again; an organizer's battlefield is theirs to set.
 */
export function useUpdatedBattlefield(view: BattleView) {
  const { data: references } = useQuery(terrainReferencesQuery(battleMatchupIds(view)))
  if (view.battlefieldFixed || !view.deploymentId) return null
  const terrain = references?.layouts.find((layout) => sameMissionId(layout.id, view.settings.terrainLayoutId))
  return terrain?.deploymentId && !sameMissionId(terrain.deploymentId, view.deploymentId) ? terrain : null
}

function LayoutsLoading() {
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-3" aria-label="Loading battlefield layouts">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="flex flex-col rounded-lg border border-edge p-3" aria-hidden>
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="mt-2 aspect-[44/60] w-full" />
          <Skeleton className="mt-3 h-9 w-full" />
        </div>
      ))}
    </div>
  )
}
