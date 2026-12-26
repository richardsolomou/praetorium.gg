import type { Command } from '../core/battle'
import type { z } from 'zod'
import type { submitSchema } from '../contracts/schemas'
import { app } from './app'
import type { PraetoriumService } from './service'
import { captureBattleCommand } from './battleTelemetry'
import { factionOnlyArmy, rosterForUse } from './rosterUsage'

/** Durable sync has its own entry point. */
export async function submitBattleCommand(
  actorId: string,
  data: z.infer<typeof submitSchema> & { workspace?: boolean; operationId?: string },
): Promise<Omit<Awaited<ReturnType<PraetoriumService['submitWithWorkspace']>>, 'battleId'>> {
  const startedAt = performance.now()
  const command = await submittedBattleCommand(actorId, data.token, data.command, data.expectedSeq)
  const instance = app()
  const { battleId, ...answer } = await instance.service[data.workspace ? 'submitWithWorkspace' : 'submit'](
    data.token,
    actorId,
    data.expectedSeq,
    command,
    await instance.rulesFor(),
    undefined,
    // A faction-only army was checked at the sender's sequence alone (`factionOnlyArmyFormat`), so it never rebases.
    data.command.kind !== 'attach-army-only',
    data.operationId,
  )
  await captureBattleCommand(actorId, battleId, command, answer, performance.now() - startedAt, 'direct')
  return answer
}

export async function submittedBattleCommand(
  userId: string,
  token: string,
  submitted: z.infer<typeof submitSchema>['command'],
  expectedSeq: number,
): Promise<Command> {
  if (submitted.kind === 'attach-saved-roster') {
    const { snapshot } = await fieldedRoster(userId, token, submitted.rosterId, submitted.playerId)
    return {
      kind: 'attach-roster',
      roster: snapshot,
      prep: null,
      painted: true,
      ...(submitted.playerId ? { playerId: submitted.playerId } : {}),
    }
  }
  // Fielded as any list is, so the log holds only `attach-roster`; who may send one is checked before it is built,
  // against the history the sender saw.
  if (submitted.kind === 'attach-army-only') {
    const { playerId, catalogueId, detachmentIds, limit } = submitted
    const format = await app().service.factionOnlyArmyFormat(token, userId, playerId, expectedSeq, limit)
    return {
      kind: 'attach-roster',
      roster: await factionOnlyArmy({ catalogueId, detachmentIds, ...format }),
      prep: null,
      painted: true,
      playerId,
    }
  }
  if (submitted.kind === 'attach-roster' && submitted.roster.built) {
    if (!submitted.roster.id) throw new Response('choose a saved roster', { status: 400 })
    return { ...submitted, roster: (await fieldedRoster(userId, token, submitted.roster.id, submitted.playerId)).snapshot }
  }
  return submitted
}

/**
 * Whatever a referee fields for a player carries that player's alerts and no notes but the player's own, since only the
 * player reads the seat's owner-only data.
 */
async function fieldedRoster(userId: string, token: string, rosterId: string, playerId?: string) {
  const player = playerId === userId ? null : await app().service.refereeFieldsFor(token, userId, playerId)
  if (!player) {
    const hidesPlan = !(await app().service.readsFieldedPlan(token, userId, playerId))
    return rosterForUse(userId, rosterId, { lent: true, hidesPlan })
  }
  const row = await app().repository.roster(rosterId)
  if (row?.userId === player && row.visibility === 'public') return rosterForUse(player, rosterId)
  return rosterForUse(userId, rosterId, { lent: true, for: player, hidesPlan: true })
}
