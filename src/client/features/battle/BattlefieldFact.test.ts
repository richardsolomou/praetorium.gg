import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { reduceBattle } from '../../../core/battle'
import { ALICE, BOB, log, NAMES, started } from '../../../core/battle.fixtures'
import { battleView } from '../../../core/battleView'
import { KOTC_BATTLEFIELD_MATCHUP_IDS, type Deployment, type TerrainLayout } from '../../../contracts/terrain'
import { terrainMatchupIds, terrainReferencesQuery } from '../../queries'
import { BattlefieldFact } from './BattlefieldFact'

const deployment: Deployment = {
  id: 'deployment',
  name: 'Hammer and Anvil',
  description: null,
  zones: [],
  attackerTerritory: null,
  objectives: Array.from({ length: 5 }, (_, x) => ({ x, y: 22 })),
}

function render(count: number | null, linked = false, objectives = deployment.objectives, layoutId: string | null = 'layout') {
  const commands = log(...started())
  const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], commands), ALICE)
  view.settings.terrainLayoutId = layoutId
  view.players[0]!.disposition = 'purge-the-foe'
  view.players[1]!.disposition = 'reconnaissance'
  const client = new QueryClient()
  if (count !== null) {
    const layout: TerrainLayout = {
      id: 'layout',
      name: 'Layout A',
      matchupId: 'purge-the-foe-vs-reconnaissance',
      variant: 1,
      deploymentId: deployment.id,
      description: null,
      pieces: [],
      geometry: {
        board: { width: 60, height: 44 },
        areas: Array.from({ length: count }, (_, x) => ({
          id: `area-${x}`,
          name: 'Terrain',
          points: [],
          markers: [],
          measurements: [],
          parts: [],
          group: null,
          objective: { position: { x, y: 22 }, group: linked && x < 2 ? 'center' : null },
        })),
      },
    }
    client.setQueryData(terrainReferencesQuery(['purge-the-foe-vs-reconnaissance', 'reconnaissance-vs-purge-the-foe']).queryKey, {
      layouts: [layout],
      templates: [],
    })
  }
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(BattlefieldFact, { view, deployment: { ...deployment, objectives }, objectives: true }),
    ),
  ).replaceAll(/<[^>]+>/g, '')
}

it('counts all six objectives from the saved layout', () => {
  expect(render(6)).toBe('BattlefieldHammer and Anvil · 6 objectives')
})
it('counts an explicitly linked pair as one objective', () => {
  expect(render(6, true)).toBe('BattlefieldHammer and Anvil · 5 objectives')
})
it('uses deployment objectives when the layout has no objective areas', () => {
  expect(render(0)).toBe('BattlefieldHammer and Anvil · 5 objectives')
})
it('waits for the saved layout before showing an objective count', () => {
  expect(render(null)).toBe('BattlefieldHammer and Anvil')
})

it('shows zero when the saved battlefield has no objectives', () => {
  expect(render(0, false, [])).toBe('BattlefieldHammer and Anvil · 0 objectives')
})
it('leaves the count out when no layout is chosen and the deployment places no objectives', () => {
  expect(render(null, false, [], null)).toBe('BattlefieldHammer and Anvil')
})

// `take-and-hold-mirror-3` names Layout C, which was on another deployment when the battle saved it (#4082).
it.each([
  ['bm-take-vs-recon-03', 'take-and-hold-vs-reconnaissance', 3],
  ['bm-take-vs-take-01', 'take-and-hold-vs-take-and-hold', 1],
  ['take-and-hold-mirror-3', 'take-and-hold-vs-take-and-hold', 2],
  ['chapter-approved-2026-2027.take-and-hold-reconnaissance-layout-c', 'take-and-hold-vs-reconnaissance', 3],
])('draws a Colosseum battle on the Chapter Approved layout %s it was saved on', (id, matchupId, played) => {
  const view = battleView({ token: 'test' }, NAMES, reduceBattle([ALICE, BOB], log(...started())), ALICE)
  view.settings.limit = 600
  view.settings.terrainLayoutId = id
  const layout = (variant: number): TerrainLayout => ({
    id: `chapter-approved-2026-2027.${matchupId.replace('-vs-', '-')}-layout-${'abc'[variant - 1]}`,
    name: `Layout ${variant}`,
    matchupId,
    variant,
    deploymentId: variant === played ? deployment.id : `deployment-${variant}`,
    description: null,
    pieces: [],
    geometry: {
      board: { width: 60, height: 44 },
      areas: Array.from({ length: variant }, (_, x) => ({
        id: `area-${x}`,
        name: 'Terrain',
        points: [],
        markers: [],
        measurements: [],
        parts: [],
        group: null,
        objective: { position: { x, y: 22 }, group: null },
      })),
    },
  })
  const client = new QueryClient()
  client.setQueryData(terrainReferencesQuery(KOTC_BATTLEFIELD_MATCHUP_IDS).queryKey, { layouts: [], templates: [] })
  client.setQueryData(terrainReferencesQuery(terrainMatchupIds(matchupId.split('-vs-'))).queryKey, {
    layouts: [layout(1), layout(2), layout(3)],
    templates: [],
  })
  const html = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(BattlefieldFact, { view, deployment, objectives: true })),
  )
  expect(html).toContain(`Hammer and Anvil · ${played} objective`)
})
