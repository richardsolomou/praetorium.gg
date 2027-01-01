import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { BattleView } from '../../../core/battleView'
import { deploymentFor } from '../../battleSummary'
import { Dialog } from '../../components/Dialog'
import { deploymentsQuery, terrainReferencesQuery } from '../../queries'
import { countLabel } from '../../text'
import { TerrainBoard } from '../reference/missions/TerrainBoard'
import { battlefieldObjectives } from '../reference/missions/terrainGeometry'
import { TerrainLayoutDialogContent } from '../reference/missions/TerrainLayoutDialogContent'
import { battleMatchupIds, battlefieldLayout, savedMatchupIds } from './battlefieldLayout'

/** The battlefield the table chose, once its map can be drawn. */
export function useBattleMap(view: BattleView) {
  const { data: deployments } = useQuery(deploymentsQuery())
  const { terrainLayoutId } = view.settings
  const query = terrainReferencesQuery(savedMatchupIds(terrainLayoutId, battleMatchupIds(view)))
  const { data: references } = useQuery({ ...query, enabled: query.enabled && Boolean(terrainLayoutId) })
  const deployment = deploymentFor(view.deploymentId, deployments)
  const layout = battlefieldLayout(terrainLayoutId, deployment, references?.layouts)
  return deployment && layout?.geometry ? { deployment, layout, geometry: layout.geometry, templates: references?.templates ?? [] } : null
}

export function BattleMapContent({ deployment, layout, templates }: NonNullable<ReturnType<typeof useBattleMap>>) {
  return (
    <TerrainLayoutDialogContent
      title={deployment.name}
      description={`${layout.name} terrain and deployment zones.`}
      layout={layout}
      deployment={deployment}
      templates={templates}
      ariaLabel={`${deployment.name} battlefield map`}
    />
  )
}

export function MapCard({ view }: { view: BattleView }) {
  const [open, setOpen] = useState(false)
  const map = useBattleMap(view)
  if (!map) return null
  const { deployment, layout, geometry, templates } = map
  return (
    <>
      <button
        type="button"
        data-map-card
        className="flex w-full items-center gap-3 rounded-lg border border-edge p-2 text-left hover:bg-raised"
        onClick={() => setOpen(true)}
      >
        <TerrainBoard
          layout={layout}
          deployment={deployment}
          templates={templates}
          className="w-24 shrink-0"
          ariaLabel={`${deployment.name} battlefield`}
        />
        <span className="min-w-0">
          <span className="block text-xs text-dim">Battlefield</span>
          <span className="block font-semibold text-bone">{deployment.name}</span>
          <span className="block text-xs text-dim">
            {layout.name} · {countLabel(battlefieldObjectives(geometry, deployment.objectives).length, 'objective')}
          </span>
          <span className="mt-1 block text-xs text-info">Open the map</span>
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open ? <BattleMapContent {...map} /> : null}
      </Dialog>
    </>
  )
}
