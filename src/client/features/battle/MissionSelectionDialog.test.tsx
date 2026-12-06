// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { reduceBattle } from '../../../core/battle'
import { ALICE, BOB, CAROL, log, NAMES, started } from '../../../core/battle.fixtures'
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

it.each([
  { allies: false, label: 'Intercessor Squad with Primaris Lieutenant' },
  { allies: true, label: 'Alice · Intercessor Squad with Primaris Lieutenant' },
])('shows the chosen guard by its unit label with allies=$allies', async ({ allies, label }) => {
  const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log(...started())), ALICE)
  if (allies) {
    view.settings.teamBattle = true
    view.players.push({ ...view.players[0]!, id: CAROL, name: 'Carol', isViewer: false })
  }
  view.deploymentId = 'deployment'
  const deployment: Deployment = {
    id: 'deployment',
    name: 'Deployment',
    description: null,
    zones: [],
    attackerTerritory: null,
    objectives: [{ x: 30, y: 22 }],
  }
  const guard = { playerId: ALICE, rosterSeq: 1, unitKey: 'u0' }
  const guards: MissionChoiceView = {
    ...choice,
    cardKey: 'burden',
    cardName: 'Burden of Trust',
    kind: 'guards',
    units: [{ ...guard, name: 'Intercessor Squad', joined: ['Primaris Lieutenant'], memberKeys: ['u0', 'u1'] }],
  }
  const client = new QueryClient()
  client.setQueryData(deploymentsQuery().queryKey, [deployment])
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const send = vi.fn()
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MissionSelectionDialog view={view} choice={guards} pending={false} send={send} onClose={() => {}} />
        </QueryClientProvider>,
      )
    })
    const picker = document.querySelector<HTMLButtonElement>('button[aria-label^="Guard for "]')!
    await act(async () => picker.click())
    const option = document.querySelector<HTMLElement>('[role="option"]')!
    expect(option.getAttribute('aria-label')).toBe(label)
    await act(async () => option.click())
    expect(picker.textContent).toBe(label)
    const record = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (button) => button.textContent === 'Record choice',
    )!
    await act(async () => record.click())
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ selection: { kind: 'guards', guards: [{ objective: expect.any(Object), unit: guard }] } }),
    )
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})

it.each([
  { centreCount: 1, answer: 'centre' },
  { centreCount: 2, answer: 'centre' },
  { centreCount: 2, answer: 'none' },
  { centreCount: 2, answer: 'manual after refresh' },
])('records $answer on a layout with $centreCount central objectives', async ({ centreCount, answer }) => {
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
          ...(answer === 'manual after refresh' ? {} : { central: index < centreCount }),
        },
        group: null,
        measurements: [],
        parts: [],
      })),
    },
  }
  const client = new QueryClient()
  client.setQueryData(deploymentsQuery().queryKey, [deployment])
  const terrainKey = terrainReferencesQuery(battleMatchupIds(view)).queryKey
  client.setQueryData(terrainKey, { layouts: [layout], templates: [] })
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
    const action = answer === 'none' ? 'Record no action' : centreCount === 1 ? 'Record centre marker' : 'Record choice'
    const button = (label: string) => [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === label)!
    if (answer === 'manual after refresh') {
      const input = dialog.querySelector<HTMLInputElement>('input[aria-label="Central objective name at the table"]')!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Table centre')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => button('Add').click())
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        await act(async () => {
          const geometry = layout.geometry!
          const areas = geometry.areas.map((area, index) => ({ ...area, objective: { ...area.objective!, central: index < centreCount } }))
          client.setQueryData(terrainKey, { layouts: [{ ...layout, geometry: { ...geometry, areas } }], templates: [] })
          await vi.advanceTimersByTimeAsync(0)
        })
      } finally {
        vi.useRealTimers()
      }
    } else {
      expect(checkboxes).toHaveLength(centreCount === 1 ? 0 : 2)
    }
    if (answer === 'centre' && centreCount === 2) {
      expect([...checkboxes].map((checkbox) => checkbox.closest('label')?.textContent)).toEqual([
        "Centre, Alice's side",
        "Centre, Bob's side",
      ])
      await act(async () => checkboxes[0]!.click())
    }
    const record = button(action)
    expect(record.disabled).toBe(false)
    await act(async () => record.click())
    expect(send).toHaveBeenCalledExactlyOnceWith({
      kind: 'select-mission',
      playerId: ALICE,
      cardKey: 'link',
      occurrence: 1,
      selection: {
        kind: 'maintain-control',
        targets:
          answer === 'none'
            ? []
            : answer === 'manual after refresh'
              ? [{ key: 'manual-table centre', name: 'Table centre' }]
              : [{ key: 'area-0', name: centreCount === 1 ? 'Centre' : "Centre, Alice's side" }],
        confirmed: answer !== 'none',
      },
    })
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})
