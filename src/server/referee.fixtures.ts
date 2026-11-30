/**
 * A group with an organizer, two members they referee, and a product database that validates and appends battle
 * commands as the module does. Imported only by tests.
 */
import { type Command, type LoggedCommand, reduceBattle, validate } from '../core/battle'
import { battleFoldArgs } from '../core/offlineBattle'
import type { RepositoryPort } from './spacetimeRepository'
import { PraetoriumService } from './service'

export const REFEREE = 'referee'
export const ANNA = 'anna'
export const BEN = 'ben'
export const CARA = 'cara'
export const DAN = 'dan'
const NAMED = new Map([REFEREE, ANNA, BEN, CARA, DAN, 'member', 'stranger'].map((id) => [id, { id, name: id.toUpperCase(), image: null }]))

/**
 * A product database for one group, which validates and appends commands as the module does: by the sender the service
 * names, refusing anything `validate` refuses for that sender.
 */
export function groupTable({ admins = [REFEREE], members = [REFEREE, ANNA, BEN, CARA, DAN, 'member'] } = {}) {
  // Who organizes the group as each request reads it, so a test can demote someone after the battle starts.
  const organizers = new Set(admins)
  const battles = new Map<string, { battle: { id: string; token: string; createdAt: number }; players: object[]; log: LoggedCommand[] }>()
  const append = (token: string, by: string, command: Command) => {
    const history = battles.get(token)!
    const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
    const refusal = validate(state, by, command)
    if (refusal) return refusal
    history.log.push({ seq: state.seq + 1, by, at: history.log.length, command })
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
      input: { battleId: string; userId: string; expectedSeq: number; command: Command },
      _external: unknown,
      resolve: (state: ReturnType<typeof reduceBattle>, command: Command) => Command = (_, command) => command,
    ) => {
      const [token, history] = [...battles].find(([, candidate]) => candidate.battle.id === input.battleId)!
      const state = reduceBattle(...battleFoldArgs(history.players as never, history.log))
      if (input.expectedSeq !== state.seq) return { result: { outcome: 'stale', seq: state.seq }, log: history.log }
      const reason = append(token, input.userId, resolve(state, input.command))
      return {
        result: reason ? { outcome: 'refused', code: 'unclassified', reason } : { outcome: 'appended', seq: state.seq + 1 },
        log: structuredClone(history.log),
      }
    },
  } as unknown as RepositoryPort
  const notices: unknown[] = []
  const service = new PraetoriumService(
    repository,
    () => 0,
    () => 0,
    { notify: (sent: unknown[]) => void notices.push(...sent) } as never,
  )
  return { service, battles, notices, organizers }
}

/** A battle the referee set up between Anna and Ben. */
export async function refereed() {
  const table = groupTable()
  const { token } = await table.service.refereeBattle(REFEREE, { groupToken: 'group', sides: [[ANNA], [BEN]], missionPackId: null })
  return { ...table, token }
}
