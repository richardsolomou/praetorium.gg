/**
 * A group with an organizer, two members they referee, and a product database that validates and appends battle
 * commands as the server does. Imported only by tests.
 */
import { type Command, type LoggedCommand, reduceBattle, validate } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import { battleFoldArgs } from '../core/offlineBattle'
import { canonicalJson } from '../core/text'
import { battleSyncSchema } from './product/procedures'
import { connectedOperationFingerprint } from './connectedOperation'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

export const REFEREE = 'referee'
export const ANNA = 'anna'
export const BEN = 'ben'
export const CARA = 'cara'
export const DAN = 'dan'
const NAMED = new Map([REFEREE, ANNA, BEN, CARA, DAN, 'member', 'stranger'].map((id) => [id, { id, name: id.toUpperCase(), image: null }]))

/**
 * A product database for one group, which validates and appends commands as the server does: by the sender the service
 * names, refusing anything `validate` refuses for that sender. Like `submit_battle`, an offline command's retry answers
 * with the sequence its operation already holds and appends nothing.
 */
export function groupTable({ admins = [REFEREE], members = [REFEREE, ANNA, BEN, CARA, DAN, 'member'] } = {}) {
  const organizers = new Set(admins)
  const battles = new Map<string, { battle: { id: string; token: string; createdAt: number }; players: object[]; log: LoggedCommand[] }>()
  // The payload fingerprint each offline operation was appended with, which `submit_battle` keeps in the stored body.
  const fingerprints = new Map<string, string>()
  const append = (token: string, by: string, command: Command, operationId?: string) => {
    const history = battles.get(token)!
    const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
    const refusal = validate(state, by, command)
    if (refusal) return refusal
    history.log.push({ seq: state.seq + 1, by, at: history.log.length, command, ...(operationId ? { operationId } : {}) })
    return null
  }
  const repository = {
    namesByIds: async (ids: readonly string[]) => new Map(ids.flatMap((id) => (NAMED.has(id) ? [[id, NAMED.get(id)!]] : []))),
    relationships: async () => [],
    groupByToken: async () => ({
      id: 'group-id',
      token: 'group',
      ownerId: 'owner',
      members: members.map((userId) => ({
        userId,
        status: 'accepted',
        role: organizers.has(userId) ? 'admin' : 'member',
        name: userId,
        image: null,
      })),
    }),
    createBattle: async (input: {
      id: string
      token: string
      userId: string
      allyIds: string[]
      opponentIds: string[]
      initialCommands: Command[]
    }) => {
      const seats = [
        { id: input.userId, side: 0 },
        ...input.allyIds.map((id) => ({ id, side: 0 })),
        ...input.opponentIds.map((id) => ({ id, side: 1 })),
      ].map((seat) => ({
        ...seat,
        name: NAMED.get(seat.id)!.name,
        image: null,
        colour: null,
        automated: false,
      }))
      battles.set(input.token, { battle: { id: input.id, token: input.token, createdAt: 0 }, players: seats, log: [] })
      for (const command of input.initialCommands) {
        const refusal = append(input.token, input.userId, command)
        if (refusal) throw new Error(refusal)
      }
      return battles.get(input.token)!.battle
    },
    battleGroups: async () => ({ current: { id: 'group-id', token: 'group', name: 'Group', visibility: 'public' }, options: [] }),
    battleHistoryByToken: async (token: string) => structuredClone(battles.get(token)),
    battleByToken: async (token: string) => structuredClone(battles.get(token)),
    submit: async (
      input: {
        battleId: string
        userId: string
        expectedSeq: number
        command: Command
        operationId?: string
        fingerprint?: string
        recordedAt?: number
      },
      _external: unknown,
      resolve: (state: ReturnType<typeof reduceBattle>, command: Command) => Command = (_, command) => command,
    ) => {
      const { operationId, fingerprint, recordedAt } = input
      // The operator stores an offline command's metadata under `$sync`, and `submit_battle` refuses the whole command
      // before reading the battle when that metadata misses its fingerprint or time.
      if (operationId && !battleSyncSchema.safeParse({ operationId, fingerprint, at: recordedAt, reportApplied: true }).success)
        throw new Error('Invalid battle command')
      const [token, history] = [...battles].find(([, candidate]) => candidate.battle.id === input.battleId)!
      const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
      const held = operationId ? history.log.find((entry) => entry.operationId === operationId) : undefined
      if (held) {
        const stored = fingerprints.get(held.operationId!)
        const connected = stored === connectedOperationFingerprint(input.expectedSeq, input.command.kind)
        const same = canonicalJson(held.command) === canonicalJson(input.command)
        if (held.by !== input.userId || !(stored === fingerprint || connected || same))
          throw new Error('Operation ID reused for a different action')
        if (stored === fingerprint || same)
          return { result: { outcome: 'appended', seq: held.seq }, log: structuredClone(history.log), applied: false }
      }
      if (input.expectedSeq !== state.seq)
        return { result: { outcome: 'stale', seq: state.seq }, log: history.log, ...(operationId ? { applied: false } : {}) }
      const reason = append(token, input.userId, resolve(state, input.command), operationId)
      if (operationId && !reason) fingerprints.set(operationId, fingerprint!)
      return {
        result: reason ? { outcome: 'refused', code: 'unclassified', reason } : { outcome: 'appended', seq: state.seq + 1 },
        log: structuredClone(history.log),
        ...(operationId ? { applied: !reason } : {}),
      }
    },
  } as unknown as RepositoryPort
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
  )
  return { service, battles }
}

/** A battle the referee set up between Anna and Ben. */
export async function refereed() {
  const table = groupTable()
  const { token } = await table.service.refereeBattle(REFEREE, { groupToken: 'group', sides: [[ANNA], [BEN]], missionPackId: null })
  return { ...table, token }
}

/**
 * A battle the referee set up between Anna and Ben and began, in its first battle round with no side's additional command
 * point gained yet, so the domain would append an exempt or ordinary +1 CP.
 */
export async function begun() {
  const table = await refereed()
  const { service, battles, token } = table
  const opened = await service.screen(token, REFEREE)
  const seq = opened.kind === 'battle' ? opened.view.seq : -1
  await service.submit(token, REFEREE, seq, builtRoster('Ultramarines', ['Intercessors']))
  await service.submit(token, REFEREE, seq + 1, { ...builtRoster('Death Guard', ['Plague Marines']), playerId: BEN } as Command)
  await service.submit(token, REFEREE, seq + 2, { kind: 'begin-battle', firstPlayerId: BEN })
  const history = battles.get(token)!
  return { ...table, status: reduceBattle(...battleFoldArgs(history.players as never, history.log)).status }
}
