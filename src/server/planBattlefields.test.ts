import { expect, it } from 'vitest'
import { plannedLayoutKey } from '../contracts/deploymentPlans'
import type { Deployment, TerrainLayout } from '../contracts/terrain'
import type { LoadedRules } from '../shared/rules'
import { planBattlefieldDigest } from './planBattlefields'

const zone = (player: string, y: number) => ({
  player,
  name: player,
  colour: '#000',
  points: [
    { x: 0, y },
    { x: 60, y },
    { x: 60, y: y + 9 },
    { x: 0, y: y + 9 },
  ],
})
const deployment = (id: string, defenderY: number): Deployment => ({
  id,
  name: id,
  description: null,
  zones: [zone('attacker', 0), zone('defender', defenderY)],
  attackerTerritory: null,
  objectives: [],
})
const layout: TerrainLayout = {
  id: 'pack.layout-a',
  name: 'Layout A',
  description: null,
  matchupId: 'disruption-vs-purge',
  variant: 1,
  deploymentId: 'pack.crucible',
  pieces: [],
  geometry: { board: { width: 60, height: 44 }, areas: [] },
}
const rules = (crucible: Deployment) =>
  ({ terrainLayouts: [layout], deployments: [crucible], terrainTemplates: [] }) as unknown as LoadedRules
const key = (you: string, opponent: string, layoutId = layout.id) => plannedLayoutKey({ packId: 'pack', you, opponent, layoutId })

it('fingerprints a plan’s layout with the deployment it is played on, from either side of its pairing', async () => {
  const served = rules(deployment('pack.crucible', 35))
  const fingerprint = await planBattlefieldDigest(served, key('disruption', 'purge'))
  expect(fingerprint).toMatch(/^[\w-]{43}$/)
  expect(await planBattlefieldDigest(served, key('purge', 'disruption'))).toBe(fingerprint)
  expect(await planBattlefieldDigest(rules(deployment('pack.crucible', 30)), key('disruption', 'purge'))).not.toBe(fingerprint)
})

it('fingerprints nothing for a layout its pairing isn’t offered, or a key that names none', async () => {
  const served = rules(deployment('pack.crucible', 35))
  expect(await planBattlefieldDigest(served, key('disruption', 'disruption'))).toBeNull()
  expect(await planBattlefieldDigest(served, key('disruption', 'purge', 'pack.layout-b'))).toBeNull()
  expect(await planBattlefieldDigest(served, 'layout-1')).toBeNull()
  expect(await planBattlefieldDigest(null, key('disruption', 'purge'))).toBeNull()
})
