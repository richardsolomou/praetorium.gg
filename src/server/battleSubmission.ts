import type { Command } from '../core/battle'
import type { z } from 'zod'
import type { submitSchema } from '../contracts/schemas'
import { app } from './app'
import type { PraetoriumService } from './service'
import { captureBattleCommand } from './battleTelemetry'
import { factionOnlyArmy, rosterForUse } from './rosterUsage'

export const EXEMPT_CP_NOT_ENABLED = 'exempt command point gains are not enabled yet'

/** A battle command from a page or an agent, with the capture both share; durable sync has its own entry point. */
export async function submitBattleCommand(
  actorId: string,
  data: z.infer<typeof submitSchema> & { workspace?: boolean },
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
  // The log reads exempt gains, but nothing writes one until the tracker sends them in a later release.
  if (submitted.kind === 'adjust-cp' && submitted.exempt) throw new Response(EXEMPT_CP_NOT_ENABLED, { status: 400 })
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
  // Fielded as any list is, so the log holds only `attach-roster`; who may send one is checked before it is built, against
  // the history the sender saw, where the append then lands or answers stale.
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
 * The list a sender fields: their own or a friend's loan, or as the battle's referee the public list of the player they
 * field it for. Whatever a referee fields for a player, named or the seat they act from, carries that player's alerts, as
 * if the player had chosen it, and no notes but the player's own, since only the player reads the seat's owner-only data.
 */
async function fieldedRoster(userId: string, token: string, rosterId: string, playerId?: string) {
  const player = playerId === userId ? null : await app().service.refereeFieldsFor(token, userId, playerId)
  if (!player) return rosterForUse(userId, rosterId, { lent: true })
  const row = await app().repository.roster(rosterId)
  if (row?.userId === player && row.visibility === 'public') return rosterForUse(player, rosterId)
  return rosterForUse(userId, rosterId, { lent: true, for: player })
}
