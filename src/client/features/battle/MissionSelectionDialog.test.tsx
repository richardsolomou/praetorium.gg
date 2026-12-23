// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi, type Mock } from 'vitest'
import { commandRefusal, reduceBattle, type Command } from '../../../core/battle'
import { ALICE, attachedRoster, BOB, CAROL, factionOnly, log, NAMES, roster, started, turns } from '../../../core/battle.fixtures'
import { battleView, type BattleView, type MissionChoiceView } from '../../../core/battleView'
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
  { allies: false, owner: ALICE, label: 'Plague Marines with Lord of Contagion' },
  { allies: true, owner: CAROL, label: 'Carol · Plague Marines with Lord of Contagion' },
])('displays and records the chosen guard with allies=$allies', async ({ allies, owner, label }) => {
  const card = { key: 'burden', name: 'Burden of Trust', selection: 'guards' as const }
  const players = allies ? [ALICE, BOB, CAROL] : [ALICE, BOB]
  const state = reduceBattle(
    players,
    log(
      [
        ALICE,
        {
          kind: 'configure-battle',
          limit: 2000,
          missionPackId: null,
          terrainLayoutId: null,
          twistId: null,
          teamBattle: allies,
          playerCount: allies ? 3 : 2,
          places: allies ? [2, 1] : [1, 1],
          clockLimitMinutes: null,
        },
      ],
      [owner, attachedRoster()],
      [BOB, roster('Opposing army')],
      ...(allies ? ([[ALICE, roster('Captain’s army')]] satisfies [string, Command][]) : []),
      [ALICE, { kind: 'set-prep', primary: null, secondaries: [], secondaryDeck: [card], secondaryMode: 'tactical', stratagems: [] }],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, { kind: 'draw-secondary', secondary: card }],
    ),
    allies ? [0, 1, 0] : [0, 1],
  )
  const view = battleView({ token: 'test' }, [...NAMES, { id: CAROL, name: 'Carol' }], state, ALICE)
  const guards = view.missionChoices!.find((candidate) => candidate.kind === 'guards')!
  const guard = { playerId: owner, rosterSeq: 2, unitKey: 'u0' }
  const deployment: Deployment = {
    id: 'deployment',
    name: 'Deployment',
    description: null,
    zones: [],
    attackerTerritory: null,
    objectives: [{ x: 30, y: 22 }],
  }
  view.deploymentId = deployment.id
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
    expect(option.textContent).toBe(label)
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

const decoys = { key: 'decoys', name: 'Decoys', selection: 'decoy' as const }
const locate = { key: 'locate', name: 'Locate and Deny', selection: 'locate-and-deny' as const }

/** Alice tracks both faction-only armies on her device, begins without recording a Defender and plays `played` steps. */
function rosterlessChoice(card: typeof decoys | typeof locate, played: number) {
  const entries: [string, Command][] = [
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        teamBattle: false,
        playerCount: 2,
        places: [1, 1],
        clockLimitMinutes: null,
      },
    ],
    [ALICE, factionOnly('Space Marines')],
    [ALICE, { ...factionOnly('Orks'), playerId: BOB }],
    [ALICE, { kind: 'set-prep', primary: card, secondaries: [], secondaryMode: 'fixed', stratagems: [] }],
    [ALICE, { kind: 'set-deployment', patternId: 'deployment' }],
    [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
    ...turns(played, ALICE),
  ]
  const fold = (...more: [string, Command][]) => reduceBattle([ALICE, BOB], log(...entries, ...more), [0, 1], [BOB])
  const view = battleView({ token: 'test' }, NAMES, fold(), ALICE)
  expect([view.attackerId, view.deploymentId]).toEqual([null, 'deployment'])
  const prompt = view.missionChoices?.find((candidate) => candidate.kind === card.selection)
  expect(prompt).toMatchObject({ cardKey: card.key, cardName: card.name, playerId: ALICE, canChoose: true })
  // Applying what the dialog sent checks that the battle accepts and saves it, not just that it was sent.
  const saved = (send: Mock) => {
    expect(send).toHaveBeenCalledOnce()
    const command = send.mock.calls[0]![0] as Command
    expect(commandRefusal(fold(), ALICE, command)).toBeNull()
    return fold([ALICE, command]).players[0]!.missionSelections.map((entry) => entry.selection)
  }
  return { view, prompt: prompt!, saved }
}

async function renderDialog(client: QueryClient, view: BattleView, prompt: MissionChoiceView, run: (send: Mock) => Promise<void>) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const send = vi.fn()
  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <MissionSelectionDialog view={view} choice={prompt} pending={false} send={send} onClose={() => {}} />
        </QueryClientProvider>,
      )
    })
    await run(send)
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
}

const dialogButton = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) => button.textContent === label)!

it('records places with a note to skip the home objective when no Defender was recorded', async () => {
  const { view, prompt, saved } = rosterlessChoice(decoys, 5)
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
    ],
    attackerTerritory: null,
    objectives: [
      { x: 7, y: 22 },
      { x: 30, y: 22 },
    ],
  }
  const client = new QueryClient()
  client.setQueryData(deploymentsQuery().queryKey, [deployment])
  await renderDialog(client, view, prompt, async (send) => {
    const dialog = document.querySelector('[role="dialog"]')!
    const places = dialog.querySelectorAll<HTMLInputElement>('fieldset[aria-label="Places with a new marker"] input[type="checkbox"]')
    expect(places).toHaveLength(2)
    expect(dialog.textContent).toContain('skip your own home objective')
    expect(dialog.querySelector('[role="switch"]')).toBeNull()
    await act(async () => places[1]!.click())
    await act(async () => dialogButton('Record choice').click())
    expect(saved(send)).toEqual([{ kind: 'decoy', targets: [expect.objectContaining({ key: 'deployment-1' })], confirmed: true }])
  })
})

it('records a place named at the table before the deployment arrives', async () => {
  const { view, prompt, saved } = rosterlessChoice(decoys, 5)
  const client = new QueryClient()
  // The deployment reference hasn't arrived, so the battlefield offers no places and the player names one by hand.
  client.setQueryDefaults(deploymentsQuery().queryKey, { enabled: false })
  await renderDialog(client, view, prompt, async (send) => {
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.querySelectorAll('fieldset[aria-label="Places with a new marker"] input[type="checkbox"]')).toHaveLength(0)
    const input = dialog.querySelector<HTMLInputElement>('input[aria-label="Objective name at the table"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Table ruin')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => dialogButton('Add').click())
    await act(async () => dialogButton('Record choice').click())
    expect(saved(send)).toEqual([{ kind: 'decoy', targets: [{ key: 'manual-table ruin', name: 'Table ruin' }], confirmed: true }])
  })
})

it('records no Locate and Deny markers when no terrain area lies outside the deployment zone', async () => {
  const { view, prompt, saved } = rosterlessChoice(locate, 0)
  const client = new QueryClient()
  client.setQueryDefaults(deploymentsQuery().queryKey, { enabled: false })
  await renderDialog(client, view, prompt, async (send) => {
    expect(document.querySelector('[role="dialog"] [role="switch"]')).toBeNull()
    await act(async () => dialogButton('Record no action').click())
    expect(saved(send)).toEqual([{ kind: 'locate-and-deny', areas: [], outsideZone: true, allEligible: true }])
  })
})

it('does not offer an objective marked under terrain the layout no longer has', async () => {
  const { view, prompt, saved } = rosterlessChoice(decoys, 5)
  const deployment: Deployment = {
    id: 'deployment',
    name: 'Deployment',
    description: null,
    zones: [],
    attackerTerritory: null,
    objectives: [
      { x: 20, y: 22 },
      { x: 40, y: 22 },
    ],
  }
  const client = new QueryClient()
  client.setQueryData(deploymentsQuery().queryKey, [deployment])
  const marked = [{ key: 'area-8', name: 'Objective 1' }]
  await renderDialog(client, view, { ...prompt, marked }, async (send) => {
    const places = document.querySelectorAll<HTMLInputElement>('fieldset[aria-label="Places with a new marker"] input[type="checkbox"]')
    expect([...places].map((place) => place.closest('label')?.textContent)).toEqual(['Objective 2'])
    await act(async () => places[0]!.click())
    await act(async () => dialogButton('Record choice').click())
    expect(saved(send)).toEqual([{ kind: 'decoy', targets: [{ key: 'deployment-1', name: 'Objective 2' }], confirmed: true }])
  })
})
