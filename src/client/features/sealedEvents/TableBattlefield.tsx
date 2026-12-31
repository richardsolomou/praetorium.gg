import { sameMissionId } from '../../../core/legacyIds'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Map as MapIcon, Maximize2, Shuffle } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { setTableBattlefield, tableBattlefields } from '../../functions'
import { battlefieldLayout, savedMatchupIds } from '../battle/battlefieldLayout'
import { useStartBattle } from '../battles/useStartBattle'
import { deploymentsQuery, terrainReferencesQuery } from '../../queries'
import { TerrainBoard } from '../reference/missions/TerrainBoard'
import { TerrainLayoutDialogContent } from '../reference/missions/TerrainLayoutDialogContent'
import { useSealedEventRefresh, type SealedEvent } from './sealedEvent'

/** A game has one table, stored at round and table zero. */
const ONLY_TABLE = { round: 0, table: 0 }

type Props = {
  sealedEvent: Pick<SealedEvent, 'eventToken' | 'battlefields'>
  token: string
  /** Whether this viewer runs the event and its battle has yet to start. */
  canChange: boolean
}

export function TableBattlefield({ sealedEvent, token, canChange }: Props) {
  const [open, setOpen] = useState(false)
  const { defaultMissionPackId: missionPackId } = useStartBattle()
  const refresh = useSealedEventRefresh(token)
  const current = sealedEvent.battlefields[0]
  const deployments = useQuery({ ...deploymentsQuery(), enabled: Boolean(current) || open })
  const available = useQuery({
    queryKey: ['table-battlefields', token],
    enabled: open,
    queryFn: async () =>
      tableBattlefields({ data: { token, eventToken: sealedEvent.eventToken, ...ONLY_TABLE, missionPackId: await missionPackId() } }),
  })
  const offered = available.data?.matchupIds ?? []
  const references = useQuery({ ...terrainReferencesQuery(offered), enabled: Boolean(offered.length) })
  const layoutId = current?.terrainLayoutId ?? null
  // The layout already set, which this table's size and armies may no longer offer.
  const savedQuery = terrainReferencesQuery(savedMatchupIds(layoutId, offered))
  const savedReferences = useQuery({ ...savedQuery, enabled: open && Boolean(available.data && layoutId) && savedQuery.enabled })
  const set = useMutation({
    mutationFn: async (battlefield: { patternId: string; terrainLayoutId: string } | 'roll' | null) =>
      setTableBattlefield({
        data: { token, eventToken: sealedEvent.eventToken, ...ONLY_TABLE, missionPackId: await missionPackId(), battlefield },
      }),
    onSuccess: refresh,
  })
  if (!current && !canChange) return null
  const saved = deployments.data?.find((pattern) => sameMissionId(pattern.id, current?.patternId))
  const name = saved?.name
  const settled = battlefieldLayout(layoutId, saved, savedReferences.data?.layouts)
  const options = (available.data?.options ?? []).flatMap((option) => {
    const layout = references.data?.layouts.find((candidate) => candidate.id === option.terrainLayoutId)
    const deployment = deployments.data?.find((pattern) => pattern.id === option.patternId)
    return layout && deployment ? [{ option, layout, deployment }] : []
  })
  const played = settled && saved ? { option: null, layout: settled, deployment: saved } : null
  // Players see the layout that was set; the organizer sees it beside the ones on offer only where it isn't one of them.
  const shown = [
    ...(played && (!canChange || !options.some(({ layout }) => layout.id === played.layout.id)) ? [played] : []),
    ...(canChange ? options : []),
  ]
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0"
        aria-label={`Battlefield: ${current ? (name ?? 'set') : 'not set'}`}
        onClick={() => setOpen(true)}
      >
        <MapIcon /> {current ? (name ?? 'Battlefield') : 'Set battlefield'}
      </Button>
      <Dialog sheet="tall" open={open} onOpenChange={setOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Battlefield</DialogTitle>
            <DialogDescription>
              {canChange
                ? 'Players see this ahead of the game and can’t change it. You can change it until the battle starts.'
                : 'Your group set this battlefield, so you can prepare for it.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {canChange ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={set.isPending || !available.data?.options.length}
                  onClick={() => set.mutate('roll')}
                >
                  <Shuffle /> Roll
                </Button>
                {current ? (
                  <Button variant="ghost" size="sm" disabled={set.isPending} onClick={() => set.mutate(null)}>
                    Let the players choose
                  </Button>
                ) : null}
              </div>
            ) : null}
            {set.error ? <Problem error={set.error} /> : null}
            {available.isError ? <Problem>Battlefields are unavailable right now. Try again shortly.</Problem> : null}
            {available.data && !available.data.options.length && !played ? (
              <p className="mt-3 text-sm text-dim">
                These sides don’t name a pair of battlefield layouts, so the players choose at the table.
              </p>
            ) : null}
            {!canChange && savedReferences.data?.layouts.length && deployments.data && !settled ? (
              <p className="mt-3 text-sm text-dim">This battlefield was set on a layout this size no longer offers.</p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              {shown.map(({ option, layout, deployment }) => {
                // A layout that moved to another deployment since it was set can be chosen again on its new one.
                const selected =
                  !option || (sameMissionId(layoutId, option.terrainLayoutId) && sameMissionId(current?.patternId, option.patternId))
                const templates = (option ? references : savedReferences).data?.templates ?? []
                return (
                  <article key={layout.id} className="flex flex-col border bg-panel p-3">
                    <Dialog>
                      <DialogTrigger
                        render={
                          <button
                            type="button"
                            className="group w-full text-left focus-visible:ring-2 focus-visible:ring-info focus-visible:outline-none"
                            aria-label={`Enlarge ${deployment.name} battlefield with ${layout.name}`}
                          />
                        }
                      >
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-sm text-dim transition-colors group-hover:text-bone">
                            {deployment.name}
                          </span>
                          <Maximize2 className="size-4 shrink-0 text-dim transition-colors group-hover:text-info" aria-hidden />
                        </span>
                        <TerrainBoard
                          layout={layout}
                          deployment={deployment}
                          templates={templates}
                          className="mt-2 w-full"
                          ariaLabel={`${deployment.name} battlefield with ${layout.name}`}
                        />
                      </DialogTrigger>
                      <TerrainLayoutDialogContent
                        title={deployment.name}
                        description={`${layout.name} terrain and deployment zones.`}
                        layout={layout}
                        deployment={deployment}
                        templates={templates}
                        ariaLabel={`${deployment.name} battlefield map`}
                      />
                    </Dialog>
                    {canChange ? (
                      <Button
                        variant={selected ? 'secondary' : 'outline'}
                        className="mt-3 w-full"
                        disabled={set.isPending || selected}
                        onClick={() => option && set.mutate(option)}
                      >
                        {selected ? 'Selected' : 'Select'}
                      </Button>
                    ) : null}
                  </article>
                )
              })}
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}
