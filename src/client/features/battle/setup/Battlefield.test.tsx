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
import { Battlefield, battlefieldOwed, updatedBattlefield } from './Battlefield'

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
    const select = () => [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent === 'Select')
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

// Setup's summary, its Start battle button and the step's highlight all read `battlefieldOwed`; beginning refuses a pair
// a revision split, so a battle without lists, where the step is otherwise optional, owes it too.
it.each([{ optional: true }, { optional: false }])(
  'holds Start battle on a layout a revision moved until it is chosen again, optional=$optional',
  ({ optional }) => {
    const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log([ALICE, roster('A')], [BOB, roster('B')])), ALICE)
    view.settings.terrainLayoutId = layout.id
    view.deploymentId = 'colosseum-before-the-revision'
    const stale = updatedBattlefield(view, [layout])
    expect(stale).toBe(layout)
    expect(battlefieldOwed(view, Boolean(stale), optional)).toBe(true)
    // What Use the updated layout sends folds into the battle's deployment.
    const chosenAgain = { ...view, deploymentId: chosen.patternId }
    const current = updatedBattlefield(chosenAgain, [layout])
    expect(current).toBeNull()
    expect(battlefieldOwed(chosenAgain, Boolean(current), optional)).toBe(false)
    const none = { ...view, deploymentId: null, settings: { ...view.settings, terrainLayoutId: null } }
    expect(battlefieldOwed(none, Boolean(updatedBattlefield(none, [layout])), optional)).toBe(!optional)
  },
)
