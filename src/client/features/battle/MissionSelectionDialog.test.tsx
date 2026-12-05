// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { reduceBattle } from '../../../core/battle'
import { ALICE, BOB, log, NAMES, started } from '../../../core/battle.fixtures'
import { battleView, type MissionChoiceView } from '../../../core/battleView'
import type { Deployment, TerrainLayout } from '../../../contracts/terrain'
import { deploymentsQuery, terrainReferencesQuery } from '../../queries'
import { battleMatchupIds } from './battlefieldLayout'
import { MissionSelectionDialog } from './MissionSelectionDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const choice = {
  cardKey: 'link',
  cardName: 'Vital Link',
  kind: 'maintain-control',
  occurrence: 1,
  chooserSide: 0,
  playerId: ALICE,
  canChoose: true,
  units: [],
} satisfies MissionChoiceView

it.each([1, 2])('records the chosen central marker on a layout with %i central objectives', async (centreCount) => {
  const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log(...started())), ALICE)
  view.settings.terrainLayoutId = 'layout'
  view.deploymentId = 'deployment'
  view.attackerId = ALICE
  view.players[0]!.disposition = 'priority-assets'
  view.players[1]!.disposition = 'disruption'
  const deployment: Deployment = {
    id: 'deployment',
    name: 'Deployment',
    description: null,
    zones: [
      {
        player: 'attacker',
        name: 'Attacker Deployment',
        colour: '#f00',
        points: [
          { x: 0, y: 0 },
          { x: 14, y: 0 },
          { x: 14, y: 44 },
          { x: 0, y: 44 },
        ],
      },
      {
        player: 'defender',
        name: 'Defender Deployment',
        colour: '#00f',
        points: [
          { x: 46, y: 0 },
          { x: 60, y: 0 },
          { x: 60, y: 44 },
          { x: 46, y: 44 },
        ],
      },
    ],
    attackerTerritory: null,
    objectives: [],
  }
  const layout: TerrainLayout = {
    id: 'layout',
    name: 'Layout',
    description: null,
    matchupId: 'disruption-vs-priority-assets',
    variant: 1,
    deploymentId: deployment.id,
    pieces: [],
    geometry: {
      board: { width: 60, height: 44 },
      areas: Array.from({ length: centreCount + 1 }, (_, index) => ({
        id: `area-${index}`,
        name: 'Terrain',
        points: [],
        markers: [],
        objective: {
          position: [
            { x: 16, y: 22 },
            { x: 44, y: 22 },
            { x: 30, y: 22 },
          ][index]!,
          group: null,
          central: index < centreCount,
        },
        group: null,
        measurements: [],
        parts: [],
      })),
    },
  }
  const client = new QueryClient()
  client.setQueryData(deploymentsQuery().queryKey, [deployment])
  client.setQueryData(terrainReferencesQuery(battleMatchupIds(view)).queryKey, { layouts: [layout], templates: [] })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const send = vi.fn()
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MissionSelectionDialog view={view} choice={choice} pending={false} send={send} onClose={() => {}} />
        </QueryClientProvider>,
      )
    })
    const dialog = document.querySelector('[role="dialog"]')!
    const checkboxes = dialog.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    const action = centreCount === 1 ? 'Record centre marker' : 'Record choice'
    expect(checkboxes).toHaveLength(centreCount === 1 ? 0 : 2)
    if (centreCount === 2) {
      expect([...checkboxes].map((checkbox) => checkbox.closest('label')?.textContent)).toEqual([
        "Centre, Alice's side",
        "Centre, Bob's side",
      ])
      const noAction = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'Record no action')
      expect(noAction?.disabled).toBe(false)
      await act(async () => noAction!.click())
      expect(send).toHaveBeenCalledWith(expect.objectContaining({ selection: { kind: 'maintain-control', targets: [], confirmed: false } }))
      send.mockClear()
      await act(async () => checkboxes[0]!.click())
    }
    const record = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === action)!
    expect(record.disabled).toBe(false)
    await act(async () => record.click())
    expect(send).toHaveBeenCalledExactlyOnceWith({
      kind: 'select-mission',
      playerId: ALICE,
      cardKey: 'link',
      occurrence: 1,
      selection: {
        kind: 'maintain-control',
        targets: [{ key: 'area-0', name: centreCount === 1 ? 'Centre' : "Centre, Alice's side" }],
        confirmed: true,
      },
    })
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})
