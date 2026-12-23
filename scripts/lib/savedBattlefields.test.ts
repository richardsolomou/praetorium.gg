import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { battlefieldLayout, battleMatchupIds } from '../../src/client/features/battle/battlefieldLayout'
import { ALICE, BOB, builtRoster } from '../../src/core/battle.fixtures'
import type { Command } from '../../src/core/battle'
import type { Deployment, TerrainLayout } from '../../src/contracts/terrain'
import { keptTables, seatedTables, writeListCopy } from './productionListCopy'
import { newlyUnresolved, savedBattles, unresolvedBattlefields, unresolvedIn } from './savedBattlefields'

const PACK = 'chapter-approved-2026-2027'
const DEPLOYMENT = `${PACK}.dawn-of-war`
const LAYOUT = `${PACK}.take-and-hold-reconnaissance-layout-c`

const deployment = (id: string, name = id): Deployment => ({
  id,
  name,
  description: null,
  zones: [],
  attackerTerritory: null,
  objectives: [],
})
const layout = (id: string, matchupId: string, variant: number | null, deploymentId: string): TerrainLayout => ({
  id,
  name: id,
  description: null,
  matchupId,
  variant,
  deploymentId,
  pieces: [],
  geometry: {
    board: { width: 60, height: 44 },
    areas: [
      {
        id: 'area-1',
        name: 'Ruin',
        points: [],
        markers: [],
        objective: { position: { x: 30, y: 22 }, group: null },
        group: null,
        measurements: [],
        parts: [],
      },
    ],
  },
})
const terrain = {
  deployments: [deployment(DEPLOYMENT, 'Dawn of War'), deployment('colosseum-deployment')],
  terrainLayouts: [
    layout(LAYOUT, 'take-and-hold-vs-reconnaissance', 3, DEPLOYMENT),
    layout('king-of-the-colosseum-1', 'king-of-the-colosseum', null, 'colosseum-deployment'),
  ],
}

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

type Saved = { limit?: number; layoutId?: string; deploymentId?: string; objective?: string }

function battleLog({ limit = 2000, layoutId = LAYOUT, deploymentId = DEPLOYMENT, objective }: Saved): [string, Command][] {
  const army = (disposition: string) => {
    const command = builtRoster('Army', ['Squad']) as Extract<Command, { kind: 'attach-roster' }>
    return { ...command, roster: { ...command.roster, built: { ...command.roster.built!, limit, disposition } } }
  }
  const primary = { key: 'target', name: 'Target', selection: 'tempting-target' as const }
  return [
    [ALICE, { kind: 'configure-battle', limit, missionPackId: null, terrainLayoutId: null, twistId: null, clockLimitMinutes: null }],
    [ALICE, army('take-and-hold')],
    [BOB, army('reconnaissance')],
    [ALICE, { kind: 'set-battlefield', patternId: deploymentId, terrainLayoutId: layoutId }],
    [ALICE, { kind: 'set-prep', primary, secondaries: [], secondaryDeck: [], secondaryMode: 'tactical', stratagems: [] }],
    ...(objective
      ? ([
          [
            ALICE,
            {
              kind: 'select-mission',
              cardKey: 'target',
              occurrence: 1,
              selection: { kind: 'tempting-target', objective: { key: objective, name: 'Centre' } },
            },
          ],
        ] satisfies [string, Command][])
      : []),
  ]
}

/** The battles as the gate reads them, from a copy written as `fetchProductionCopy.ts` writes one. */
async function read(battles: Record<string, Saved>, tables = seatedTables()) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-battlefields-'))
  directories.push(directory)
  const rows: Partial<Record<string, unknown[]>> = {
    commands: Object.entries(battles).flatMap(([id, saved]) =>
      battleLog(saved).map(([by, command], at) => ({
        key: `${id}/${at}`,
        battle_id: id,
        seq: at + 1,
        user_id: by,
        at,
        body: JSON.stringify(command),
      })),
    ),
    battle_users: Object.keys(battles).flatMap((id) =>
      [ALICE, BOB].map((user, side) => ({ battle_id: id, user_id: user, side, joined_at: side, claimed_seat: null })),
    ),
  }
  const lines = [{ capturedAt: '2026-12-23T10:00:00+00:00' }, ...tables.flatMap((table) => [{ table }, ...(rows[table] ?? [])])]
  fs.writeFileSync(path.join(directory, 'rows'), lines.map((line) => JSON.stringify(line)).join('\n'))
  await writeListCopy(path.join(directory, 'rows'), path.join(directory, 'copy.ndjson.gz'), tables)
  return savedBattles(path.join(directory, 'copy.ndjson.gz'))
}
const unresolved = async (saved: Saved) => unresolvedIn((await read({ battle: saved }))[0]!, terrain)

it('finds a current layout, and an older layout or deployment the app maps itself', async () => {
  expect(await unresolved({ objective: 'area-1' })).toEqual([])
  expect(await unresolved({ layoutId: 'bm-take-vs-recon-03', objective: 'area-1' })).toEqual([])
  // Many battles stored their deployment by its plain name.
  expect(await unresolved({ deploymentId: 'dawn-of-war', objective: 'area-1' })).toEqual([])
})

it('names a layout, a deployment and an objective nothing answers to, but no objective the player named', async () => {
  expect(await unresolved({ layoutId: 'gone' })).toEqual([`layout gone on ${DEPLOYMENT}`])
  expect(await unresolved({ deploymentId: 'gone' })).toEqual(['deployment gone', `layout ${LAYOUT} on gone`])
  expect(await unresolved({ objective: 'area-9' })).toEqual([`objective area-9 of ${LAYOUT} on ${DEPLOYMENT}`])
  expect(await unresolved({ objective: 'manual-centre' })).toEqual([])
})

// The screen fetches a Colosseum battle's layouts by its size, so a layout in the release can still be out of its reach
// (#4111). Whether it is belongs to the app, so this holds the report to the app's answer, whichever that is.
it.each([LAYOUT, 'bm-take-vs-recon-03'])('reports a Colosseum battle on %s exactly when the app finds no map for it', async (layoutId) => {
  const [battle] = await read({ battle: { limit: 600, layoutId } })
  const reached = battleMatchupIds(battle!.view)
  const map = battlefieldLayout(
    battle!.view.settings.terrainLayoutId,
    { id: DEPLOYMENT },
    terrain.terrainLayouts.filter(({ matchupId }) => reached.includes(matchupId)),
  )
  expect(unresolvedIn(battle!, terrain)).toEqual(map ? [] : [`layout ${layoutId} on ${DEPLOYMENT} at King of the Colosseum`])
})

it('compares two runs by what the later one newly loses, naming no battle and no count', async () => {
  const battles = await read({ 'battle-a': {}, 'battle-b': {}, 'battle-c': { layoutId: 'gone' } })
  const before = unresolvedBattlefields(battles, terrain)
  const after = unresolvedBattlefields(battles, { ...terrain, terrainLayouts: [] })
  expect(newlyUnresolved(before, before)).toEqual([])
  expect(newlyUnresolved(before, after)).toEqual([`layout ${LAYOUT} on ${DEPLOYMENT}`])
  expect(newlyUnresolved(before, {})).toEqual(['no saved battles'])
  expect(newlyUnresolved(before, unresolvedBattlefields(battles.slice(1), terrain))).toEqual(['the two runs read different battles'])
})

it('refuses a copy without seats, as CI writes one, and says how to take one that has them', async () => {
  await expect(read({ battle: {} }, keptTables())).rejects.toThrow('pnpm exec tsx scripts/fetchProductionCopy.ts')
})
