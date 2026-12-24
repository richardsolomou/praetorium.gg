import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { battlefieldLayout, battleMatchupIds, savedMatchupIds } from '../../src/client/features/battle/battlefieldLayout'
import { battlefieldObjectives } from '../../src/client/features/reference/missions/terrainGeometry'
import { isKotcLimit, reduceBattle } from '../../src/core/battle'
import { battleView, type BattleView } from '../../src/core/battleView'
import { groupBy } from '../../src/core/collections'
import { deploymentFor } from '../../src/core/deploymentName'
import type { MissionSelection } from '../../src/core/missionSelections'
import { battleLog, seatedFrom } from '../../src/server/product/procedures'
import type { LoadedRules } from '../../src/shared/rules'
import { u64 } from './productionRosters'

type Terrain = Pick<LoadedRules, 'deployments' | 'terrainLayouts'>
export type SavedBattle = { id: string; view: BattleView; objectiveKeys: string[] }
/** What of each battle's battlefield doesn't resolve, by a hash of the battle's ID, so the file names no battle. */
export type Unresolved = Record<string, string[]>

/** The objectives a mission choice saved. One the player named at the table (`manual-`) stands for no marker on the map. */
function objectiveKeysIn(selection: MissionSelection): string[] {
  const places =
    selection.kind === 'guards'
      ? selection.guards.map((guard) => guard.objective)
      : selection.kind === 'consecrate'
        ? selection.consecrations.map((consecration) => consecration.objective)
        : selection.kind === 'tempting-target'
          ? [selection.objective]
          : 'targets' in selection
            ? selection.targets
            : []
  return places.flatMap(({ key }) => (key.startsWith('manual-') ? [] : [key]))
}

/** Every battle in a local production copy (`scripts/fetchProductionCopy.ts`), folded from its log and seats as the server folds it. */
export async function savedBattles(file: string): Promise<SavedBattle[]> {
  const commands: Parameters<typeof battleLog>[0][number][] = []
  const seats: Parameters<typeof seatedFrom>[1][number][] = []
  let seated = false
  for await (const line of createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue
    const { product, rows = [] } = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    if (product === 'commands')
      for (const row of rows)
        commands.push({
          key: String(row.key),
          battleId: String(row.battleId),
          seq: Number(row.seq),
          userId: String(row.userId),
          at: BigInt(u64(row.at)),
          body: String(row.body),
        })
    if (product !== 'battleSeats') continue
    seated = true
    for (const row of rows)
      seats.push({
        key: '',
        battleId: String(row.battleId),
        userId: String(row.userId),
        side: Number(row.side),
        joinedAt: BigInt(u64(row.joinedAt)),
        claimedSeat: typeof row.claimedSeat === 'string' ? row.claimedSeat : undefined,
        guestName: undefined,
      })
  }
  if (!seated) throw new Error(`${file} holds no battle seats: take a fresh copy with \`pnpm exec tsx scripts/fetchProductionCopy.ts\``)
  const seatsOf = groupBy(seats, (seat) => seat.battleId)
  return [...groupBy(commands, (command) => command.battleId)].map(([id, log]) => {
    // Who plays an automated seat never changes the battlefield, so the copy leaves that out.
    const battle = seatedFrom({ id, token: '', createdAt: 0n }, seatsOf.get(id) ?? [], new Set())
    const state = reduceBattle(
      battle.seats.map((seat) => seat.id),
      battleLog(log, battle.rows),
      battle.seats.map((seat) => seat.side),
    )
    const players = battle.seats.map((seat) => ({ id: seat.id, name: '' }))
    return {
      id,
      view: battleView({ token: '' }, players, state, players[0]?.id ?? ''),
      objectiveKeys: state.players.flatMap((player) => player.missionSelections.flatMap((saved) => objectiveKeysIn(saved.selection))),
    }
  })
}

/**
 * What the battle screen can't find of a battle's saved battlefield, read as `BattlefieldFact` and `MissionSelectionDialog`
 * read it: among the layouts `terrainReferences` answers for the matchups they ask it for, never every layout there is.
 */
export function unresolvedIn({ view, objectiveKeys }: Omit<SavedBattle, 'id'>, rules: Terrain): string[] {
  const { deploymentId } = view
  const { terrainLayoutId, limit } = view.settings
  // With no deployment the screen reads "Not chosen" and looks for nothing.
  if (!deploymentId) return []
  const matchupIds = savedMatchupIds(terrainLayoutId, battleMatchupIds(view))
  const layouts = rules.terrainLayouts.filter((layout) => matchupIds.includes(layout.matchupId))
  const deployment = deploymentFor(deploymentId, rules.deployments)
  const layout = battlefieldLayout(terrainLayoutId, deployment, layouts)
  const markers = !deployment || (terrainLayoutId && !layout) ? [] : battlefieldObjectives(layout?.geometry ?? null, deployment.objectives)
  const placed = new Set(markers.map((marker) => marker.key))
  const where = `${terrainLayoutId ?? 'no layout'} on ${deploymentId}${isKotcLimit(limit) ? ' at King of the Colosseum' : ''}`
  return [
    ...(deployment ? [] : [`deployment ${deploymentId}`]),
    ...(terrainLayoutId && !layout ? [`layout ${where}`] : []),
    ...[...new Set(objectiveKeys)].filter((key) => !placed.has(key)).map((key) => `objective ${key} of ${where}`),
  ]
}

export const unresolvedBattlefields = (battles: readonly SavedBattle[], rules: Terrain): Unresolved =>
  Object.fromEntries(
    battles.map((battle) => [createHash('sha256').update(`battle:${battle.id}`).digest('hex').slice(0, 16), unresolvedIn(battle, rules)]),
  )

/**
 * What `after` no longer resolves that `before` did, named once each however many battles hold it. Everything named
 * resolved before, so it is an ID the catalogue or the app's own maps know, never text only a player's log holds. The two
 * runs must read one copy, or a battle only one of them holds would go unchecked.
 */
export function newlyUnresolved(before: Unresolved, after: Unresolved): string[] {
  const keys = Object.keys(after)
  if (!keys.length) return ['no saved battles']
  if (keys.length !== Object.keys(before).length || keys.some((key) => !(key in before))) return ['the two runs read different battles']
  return [...new Set(keys.flatMap((key) => after[key]!.filter((name) => !before[key]!.includes(name))))].toSorted()
}
