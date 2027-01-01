// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { reduceBattle } from '../../../../core/battle'
import { ALICE, BOB, log, NAMES, roster } from '../../../../core/battle.fixtures'
import { battleView, type BattleView } from '../../../../core/battleView'
import { KOTC_MATCHUP_ID, KOTC_BATTLEFIELD_MATCHUP_IDS, type Deployment, type TerrainLayout } from '../../../../contracts/terrain'
import { deploymentsQuery, terrainReferencesQuery } from '../../../queries'
import { Battlefield } from './Battlefield'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const deployment: Deployment = {
  id: 'colosseum',
  name: 'Colosseum',
  description: null,
  zones: [],
  attackerTerritory: null,
  objectives: [],
}
const layout: TerrainLayout = {
  id: 'colosseum-layout',
  name: 'Colosseum',
  description: null,
  matchupId: KOTC_MATCHUP_ID,
  variant: null,
  deploymentId: deployment.id,
  pieces: [],
  geometry: { board: { width: 44, height: 30 }, areas: [] },
}
const chosen = { kind: 'set-battlefield', patternId: deployment.id, terrainLayoutId: layout.id }

it.each([{ optional: true }, { optional: false }])(
  'chooses the only Colosseum layout by itself only when a battlefield is required, optional=$optional',
  async ({ optional }) => {
    const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log([ALICE, roster('A')], [BOB, roster('B')])), ALICE)
    view.settings.limit = 500
    view.settings.terrainLayoutId = null
    view.deploymentId = null
    const client = new QueryClient()
    client.setQueryData(deploymentsQuery().queryKey, [deployment])
    client.setQueryData(terrainReferencesQuery(KOTC_BATTLEFIELD_MATCHUP_IDS).queryKey, { layouts: [layout], templates: [] })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const send = vi.fn()
    const render = (shown: BattleView) =>
      act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <Battlefield view={shown} send={send} pending={false} optional={optional} />
          </QueryClientProvider>,
        )
      })
    const select = () =>
      [...container.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.getAttribute('aria-label') === 'Select Colosseum',
      )
    try {
      await render(view)
      if (!optional) {
        expect(send).toHaveBeenCalledExactlyOnceWith(chosen, expect.anything())
        return
      }
      expect(send).not.toHaveBeenCalled()
      expect(select()).toBeDefined()
      await act(async () => select()!.click())
      expect(send).toHaveBeenCalledExactlyOnceWith(chosen)
      await render({
        ...view,
        deploymentId: deployment.id,
        settings: { ...view.settings, terrainLayoutId: layout.id },
        seq: view.seq + 1,
      })
      await render({ ...view, seq: view.seq + 2 })
      expect(send).toHaveBeenCalledOnce()
      expect(select()).toBeDefined()
    } finally {
      await act(async () => root.unmount())
      client.clear()
      container.remove()
    }
  },
)

it('offers a chosen layout again with the deployment a layout revision moved it to', async () => {
  const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log([ALICE, roster('A')], [BOB, roster('B')])), ALICE)
  view.settings.limit = 500
  view.settings.terrainLayoutId = layout.id
  view.deploymentId = 'colosseum-before-the-revision'
  const client = new QueryClient()
  client.setQueryData(deploymentsQuery().queryKey, [deployment])
  client.setQueryData(terrainReferencesQuery(KOTC_BATTLEFIELD_MATCHUP_IDS).queryKey, { layouts: [layout], templates: [] })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const send = vi.fn()
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Battlefield view={view} send={send} pending={false} optional />
        </QueryClientProvider>,
      )
    })
    expect(container.textContent).toContain('This layout changed since it was chosen and now deploys on Colosseum.')
    const use = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Use the updated layout',
    )
    await act(async () => use!.click())
    expect(send).toHaveBeenCalledExactlyOnceWith(chosen)
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})

it('keeps the printed letter when only Layout C is available', async () => {
  const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log([ALICE, roster('A')], [BOB, roster('B')])), ALICE)
  view.settings.limit = 2000
  for (const player of view.players) player.disposition = 'disruption'
  const matchupId = 'disruption-vs-disruption'
  const layouts = [1, 2, 3].map((variant) => ({
    ...layout,
    matchupId,
    variant,
    id: `layout-${variant}`,
    name: `Terrain ${variant}`,
    deploymentId: `deployment-${variant}`,
  }))
  const client = new QueryClient()
  client.setQueryData(
    deploymentsQuery().queryKey,
    layouts.map((entry) => ({ ...deployment, id: entry.deploymentId, name: 'Search and Destroy' })),
  )
  client.setQueryData(terrainReferencesQuery([matchupId]).queryKey, { layouts, templates: [] })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <Battlefield view={view} send={vi.fn()} pending={false} allowedIds={['deployment-3']} />
        </QueryClientProvider>,
      )
    })
    expect(container.querySelector('button[aria-label^="Enlarge terrain layout C:"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="Select layout C: Search and Destroy"]')).not.toBeNull()
    expect(container.querySelectorAll('button[aria-label^="Enlarge terrain layout"]')).toHaveLength(1)
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})
