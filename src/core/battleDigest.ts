import { listUnitCount } from './attachedUnits'
import { type BattleState, type BuiltRoster, type LoggedCommand, type PlayerId, sidePaintedPoints } from './battle'
import { sideCaptain, sideDisposition } from './battleSides'
import { opposingSide } from './battlePrimitives'
import { copiedArmy } from './rosterCopies'

/** Raise this whenever what a digest holds changes: stored digests of another version are refolded after a server starts. */
export const BATTLE_DIGEST_VERSION = 1

/** A list never needs its units or the log that built it. */
export type DigestSeat = {
  id: PlayerId
  side: number
  automated: boolean
  /** Null before one is attached. */
  army: string | null
  built: Omit<BuiltRoster, 'revision' | 'picks' | 'units' | 'strategicReserveLimit' | 'detachmentPointBudget' | 'dispositions'> | null
  /** The army and detachments a copy of the list would be saved under today, which discovery filters by. */
  copied: { catalogueId: string; detachmentIds: string[] } | null
  fielded: string[]
  /** A digest folded before this field reads as not custom, so an army fielded with a custom unit through an older release lacks it. */
  custom?: true
  unitCount: number
  primary: number
  secondary: number
  /** Primary plus secondary, with the side's painted bonus on the seat that carries the side's score. */
  score: number
  cpSpent: number
  matchup: { own: string | null; opposing: string | null }
  stratagems: { key: string; name: string; cp: number; detachment?: string }[]
  cards: { key: string; name: string; points: number }[]
  primaryCard: { key: string; name: string } | null
}

/** One fold of a log, small enough for a list to read hundreds. */
export type BattleDigest = Pick<
  BattleState,
  'status' | 'round' | 'phase' | 'firstPlayerId' | 'deploymentId' | 'settings' | 'result' | 'groupId' | 'eventToken' | 'sealedEventToken'
> & {
  version: number
  lastCommandAt: number | null
  /** The version a device copy of the battle is saved at. */
  lastSeq: number
  seats: DigestSeat[]
}

export function battleDigest(state: BattleState, log: readonly Pick<LoggedCommand, 'at' | 'seq'>[]): BattleDigest {
  return {
    version: BATTLE_DIGEST_VERSION,
    status: state.status,
    round: state.round,
    phase: state.phase,
    firstPlayerId: state.firstPlayerId,
    deploymentId: state.deploymentId,
    settings: state.settings,
    result: state.result,
    groupId: state.groupId,
    eventToken: state.eventToken,
    sealedEventToken: state.sealedEventToken,
    lastCommandAt: log.at(-1)?.at ?? null,
    lastSeq: log.at(-1)?.seq ?? 0,
    seats: state.players.map((player) => {
      const built = player.roster?.built
      const opposing = opposingSide(state, player.side)
      // Cards chosen for a battle still scored by hand, or one that ended so, were never played.
      const played = !state.settings.missionsLater
      const copy =
        built &&
        copiedArmy({
          catalogueId: built.catalogueId,
          detachmentIds: built.detachmentIds ?? [],
          picks: built.picks ?? [],
          playedAt: player.roster?.fieldedAt ?? log.at(-1)?.at,
        })
      return {
        id: player.id,
        side: player.side,
        automated: player.automated,
        army: player.roster?.name ?? null,
        built: built
          ? {
              catalogueId: built.catalogueId,
              ...(built.edition ? { edition: built.edition } : {}),
              limit: built.limit,
              ...(built.pointsBudget === undefined ? {} : { pointsBudget: built.pointsBudget }),
              detachment: built.detachment,
              ...(built.detachments ? { detachments: built.detachments } : {}),
              disposition: built.disposition,
              ...(built.detachmentIds ? { detachmentIds: built.detachmentIds } : {}),
              ...(built.waivedRules ? { waivedRules: built.waivedRules } : {}),
            }
          : null,
        copied: copy ? { catalogueId: copy.catalogueId, detachmentIds: [...copy.detachmentIds] } : null,
        fielded: [
          ...new Set([...(built?.picks ?? []).map((pick) => pick.entryId), ...(built?.units ?? []).flatMap((unit) => unit.entryId ?? [])]),
        ],
        ...(built?.units.some((unit) => unit.custom) ? { custom: true as const } : {}),
        unitCount: listUnitCount(built?.picks ?? []),
        primary: player.primary,
        secondary: player.secondary,
        score:
          player.primary +
          player.secondary +
          (state.status !== 'setup' && player.id === sideCaptain(state, player.side).id ? sidePaintedPoints(state, player.side) : 0),
        cpSpent: player.cpSpent,
        matchup: {
          own: sideDisposition(state, player.side),
          opposing: opposing === undefined ? null : sideDisposition(state, opposing),
        },
        stratagems: player.uses.map(({ key, name, cp }) => {
          const detachment = player.stratagems.find((stratagem) => stratagem.key === key)?.detachment
          return { key, name, cp, ...(detachment ? { detachment } : {}) }
        }),
        cards: [...new Map((played ? player.secondaries : []).map((secondary) => [secondary.key, secondary])).values()]
          .filter((secondary) => player.secondaryStatus[secondary.key] !== 'returned')
          .map(({ key, name }) => ({ key, name, points: player.scored[key] ?? 0 })),
        primaryCard: player.primaryCard ? { key: player.primaryCard.key, name: player.primaryCard.name } : null,
      }
    }),
  }
}
