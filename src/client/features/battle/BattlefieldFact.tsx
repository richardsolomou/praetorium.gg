import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { BattleView } from '../../../core/battleView'
import type { Deployment } from '../../../contracts/terrain'
import { terrainReferencesQuery } from '../../queries'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/Dialog'
import { Fact } from '../../components/Fact'
import { battlefieldObjectives } from '../reference/missions/terrainGeometry'
import { TerrainLayoutDialogContent } from '../reference/missions/TerrainLayoutDialogContent'
import { battleMatchupIds, battlefieldLayout, savedMatchupIds } from './battlefieldLayout'
import { countLabel } from '../../text'

export function BattlefieldFact({
  view,
  deployment,
  objectives = false,
}: {
  view: BattleView
  deployment: Deployment | null
  objectives?: boolean
}) {
  const [open, setOpen] = useState(false)
  const query = terrainReferencesQuery(savedMatchupIds(view.settings.terrainLayoutId, battleMatchupIds(view)))
  const references = useQuery({ ...query, enabled: (open || objectives) && Boolean(view.settings.terrainLayoutId) && query.enabled })
  const layout = battlefieldLayout(view.settings.terrainLayoutId, deployment, references.data?.layouts)

  if (!deployment) return <Fact label="Battlefield" value="Not chosen" />

  const count = layout
    ? battlefieldObjectives(layout.geometry, deployment.objectives).length
    : view.settings.terrainLayoutId
      ? null
      : // A Chapter Approved deployment leaves its objectives to the layout, so with none chosen there is nothing to count.
        deployment.objectives.length || null
  const value = objectives && count !== null ? `${deployment.name} · ${countLabel(count, 'objective')}` : deployment.name
  return (
    <div className="min-w-0">
      <dt className="text-xs text-dim">Battlefield</dt>
      <dd>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger
            render={
              <button
                type="button"
                aria-label={value}
                className="block max-w-full truncate text-left text-info underline underline-offset-2 hover:text-bone"
              />
            }
            title={value}
          >
            {value}
          </DialogTrigger>
          {view.settings.terrainLayoutId && !layout ? (
            <DialogContent size="md">
              <DialogHeader>
                <DialogTitle>{deployment.name}</DialogTitle>
                <DialogDescription>Battlefield layout</DialogDescription>
              </DialogHeader>
              <DialogBody>
                <output className="text-dim">
                  {references.isFetching
                    ? 'Loading battlefield…'
                    : query.enabled && !references.data?.layouts.length
                      ? 'The saved battlefield layout is unavailable right now. Try again shortly.'
                      : 'This battle was saved on a layout this size no longer offers.'}
                </output>
              </DialogBody>
            </DialogContent>
          ) : (
            <TerrainLayoutDialogContent
              title={deployment.name}
              description={layout ? `${layout.name} terrain and deployment zones.` : 'Deployment zones.'}
              layout={layout ?? { name: deployment.name, pieces: [], geometry: null }}
              deployment={deployment}
              templates={references.data?.templates ?? []}
              ariaLabel={`${deployment.name} battlefield map`}
            />
          )}
        </Dialog>
      </dd>
    </div>
  )
}
