import { type BattleMoment, type BattleState, type Command, commandRefusal, type PlayerId, type PlayerState, type Refusal } from './battle'
import type { SecondaryMode } from './battleLimits'
import { sideCaptain, sideDisposition, sideDispositionChoices, sideWarlord, sideWarlordChoices } from './battleSides'
import { allowsFactionOnly, FIXED_SECONDARIES } from './battleFormat'
import { missionsOpen, openPlaces, setupOpen } from './battleSeats'
import { armiesRefusal, missionsIn, sideMissionsIn } from './battlePrep'
import { sidePlayers } from './battlePrimitives'

type Answer = 'in' | 'missing'

export type SetupSeat = {
  side: number
  /** Null for a place nobody has joined. */
  playerId: PlayerId | null
  army: Answer
  mayTakeArmy: boolean
  /** Only a duel tracked on one device fields an army that is its faction and Detachments alone. */
  mayTakeFactionOnly: boolean
  maySetPainted: boolean
}

export type SetupMission = { id: string; name: string; deploymentIds: string[] }

export type SetupSide = {
  side: number
  /** The seat its cards are recorded for; null while nobody sits on the side. */
  captainId: PlayerId | null
  filled: boolean
  armiesIn: boolean
  /** Its primary, and a deck to draw from or both fixed cards; always missing while the battle is scored by hand. */
  missions: Answer
  /** In play without a primary, which only dealing the missions records. */
  maySetSecondaries: boolean
  /** Known once both sides' Force Dispositions are; null too where no rules are loaded. */
  mission: SetupMission | null
  secondaryMode: SecondaryMode
  fixed: string[]
  disposition: Answer
  maySetDisposition: boolean
  /** Missing only where allies brought more than one Warlord and have not said whose leads. */
  warlord: Answer
  maySetWarlord: boolean
}

export type BattleSetupStanding = {
  /** Before the battle begins, how `begin-battle` would start it; then how it is scored. */
  scoring: 'by-hand' | 'dealt'
  seats: SetupSeat[]
  sides: SetupSide[]
  missionPack: 'in' | 'none'
  maySetMissionPack: boolean
  battlefield: Answer
  maySetBattlefield: boolean
  attacker: Answer
  maySetAttacker: boolean
  /** Why the battle can't deal missions although every army is in, and before it begins every side's cards too. */
  problem: Refusal | null
  /** With the `set-prep` that carries both sides' cards (`deals`). */
  mayDeal: boolean
  dealtFrom: BattleMoment | null
}

const answer = (known: boolean): Answer => (known ? 'in' : 'missing')

/**
 * Each `maySet` asks `commandRefusal`, so the screen never offers what the battle would refuse; `battleViewRules` supplies what only the
 * rules can tell.
 */
export function battleSetupStanding(
  state: BattleState,
  { dealRefusal = null, missions = [] }: { dealRefusal?: Refusal | null; missions?: readonly (SetupMission | null)[] },
): BattleSetupStanding {
  const opener = state.players[0]?.id
  const accepts = (command: Command) => opener !== undefined && commandRefusal(state, opener, command) === null
  const settingUp = state.status === 'setup'
  const dealt: Refusal | null =
    settingUp && opener !== undefined
      ? (commandRefusal(state, opener, { kind: 'begin-battle', firstPlayerId: opener, missions: 'dealt' }) ?? dealRefusal)
      : null
  const open = openPlaces(state)
  const answerable = setupOpen(state) && !state.sealedEventToken
  const { settings } = state
  const fixedShort = (cards: PlayerState) =>
    cards.secondaryMode === 'fixed' && Boolean(cards.secondaryDeck?.length) && cards.secondaries.length < FIXED_SECONDARIES
  const armed = !open.some(Boolean) && state.players.every((player) => player.roster)
  const battlefield: Command =
    state.deploymentId === null
      ? { kind: 'set-deployment', patternId: null }
      : { kind: 'set-battlefield', patternId: state.deploymentId, terrainLayoutId: settings.terrainLayoutId ?? 'unrecorded' }
  const problem =
    armed && setupOpen(state) ? (armiesRefusal(state) ?? (settingUp ? (missionsIn(state) ? dealt : null) : dealRefusal)) : null
  return {
    scoring: (settingUp ? opener !== undefined && !dealt : !settings.manual) ? 'dealt' : 'by-hand',
    seats: [0, 1].flatMap((side) => [
      ...sidePlayers(state, side).map((player) => ({
        side,
        playerId: player.id,
        army: answer(player.roster !== null),
        mayTakeArmy: answerable,
        mayTakeFactionOnly: answerable && player.roster === null && allowsFactionOnly(state),
        maySetPainted: accepts({ kind: 'set-painted', painted: !player.painted, playerId: player.id }),
      })),
      ...Array.from({ length: open[side]! }, () => ({
        side,
        playerId: null,
        army: 'missing' as const,
        mayTakeArmy: false,
        mayTakeFactionOnly: false,
        maySetPainted: false,
      })),
    ]),
    sides: [0, 1].map((side) => {
      const players = sidePlayers(state, side)
      const captain = players.length ? sideCaptain(state, side) : null
      const dispositions = sideDispositionChoices(state, side)
      const warlords = sideWarlordChoices(state, side)
      const filled = players.length > 0 && !open[side]
      const mission = missions[side]
      return {
        side,
        captainId: captain?.id ?? null,
        filled,
        armiesIn: filled && players.every((player) => player.roster !== null),
        missions: answer(captain !== null && sideMissionsIn(captain)),
        // A manually tracked battle records no cards.
        maySetSecondaries: captain !== null && (settingUp ? !settings.manual : missionsOpen(state)),
        mission: mission ? { id: mission.id, name: mission.name, deploymentIds: mission.deploymentIds } : null,
        secondaryMode: captain?.secondaryMode ?? 'tactical',
        fixed: captain?.secondaryMode === 'fixed' ? captain.secondaries.map((card) => card.key) : [],
        disposition: answer(players.length > 0 && sideDisposition(state, side) !== null),
        maySetDisposition: dispositions.length > 0 && accepts({ kind: 'set-side-disposition', side, disposition: dispositions[0]! }),
        warlord: answer(warlords.length <= 1 || sideWarlord(state, side) !== null),
        maySetWarlord: warlords.length > 1 && accepts({ kind: 'set-side-warlord', side, playerId: warlords[0]! }),
      }
    }),
    missionPack: settings.missionPackId === null ? 'none' : 'in',
    maySetMissionPack: setupOpen(state) && !state.battlefieldFixed,
    battlefield: answer(state.deploymentId !== null),
    maySetBattlefield: accepts(battlefield),
    attacker: answer(state.attackerId !== null),
    maySetAttacker: opener !== undefined && accepts({ kind: 'set-attacker', attackerId: opener }),
    problem,
    mayDeal: missionsOpen(state) && armed && !problem && settings.missionPackId !== null && !state.players.some(fixedShort),
    dealtFrom: state.dealtFrom ?? null,
  }
}
