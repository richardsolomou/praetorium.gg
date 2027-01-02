import { DEPLOY_STEPS, type DeployStep } from '../../../../core/battleLimits'
import { openPlaces } from '../../../../core/battleSeats'
import { FIXED_SECONDARIES } from '../../../../core/battleFormat'
import type { BattleSetupStanding } from '../../../../core/battleSetup'
import type { BattleView } from '../../../../core/battleView'
import { missionCardsReady, sideName, type Side } from '../../../sides'
import { battleMatchupIds } from '../battlefieldLayout'
import { deployStepsFor } from './deploySteps'

type SetupView = Pick<BattleView, 'status' | 'settings' | 'players' | 'deploymentId' | 'attackerId' | 'sealedEventToken'> & {
  setup?: BattleSetupStanding
}

/** One thing a battle plays with that the table fills in, before the first turn or while it plays, or never. */
export type SetupItem = {
  /** Names its row, and the dialog the row opens. */
  id: string
  kind: 'place' | 'army' | 'missions' | 'battlefield' | 'attacker' | DeployStep
  side?: number
  playerId?: string
  done: boolean
  /** What has to be in before it can be answered, as the row reads it. */
  waits?: string
  owed?: string
}

/**
 * A view from an older server, or cached before the field existed, is read as that server's rules had it:
 * everything open until the battle begins, and nothing after.
 */
export function setupStanding(view: SetupView, table: readonly Side[]): BattleSetupStanding {
  if (view.setup) return view.setup
  const settingUp = view.status === 'setup'
  const open = openPlaces(view)
  const answer = (known: boolean): 'in' | 'missing' => (known ? 'in' : 'missing')
  const armed = table.length === 2 && !open.some(Boolean) && view.players.every((player) => player.roster)
  const ready = armed && !view.settings.manual && table.every(missionCardsReady)
  return {
    scoring: (settingUp ? ready : !view.settings.manual) ? 'dealt' : 'by-hand',
    seats: [0, 1].flatMap((side) => [
      ...view.players
        .filter((player) => player.side === side)
        .map((player) => ({
          side,
          playerId: player.id,
          army: answer(player.roster !== null),
          mayTakeArmy: settingUp && !view.sealedEventToken,
          mayTakeFactionOnly: false,
          maySetPainted: settingUp,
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
    sides: [0, 1].map((index) => {
      const side = table.find((candidate) => candidate.index === index)
      return {
        side: index,
        captainId: side?.captain.id ?? null,
        filled: Boolean(side) && !open[index],
        armiesIn: Boolean(side?.armies.every((army) => army.roster)) && !open[index],
        missions: answer(Boolean(side?.primaryCard && missionCardsReady(side))),
        maySetSecondaries: settingUp && !view.settings.manual,
        mission: null,
        secondaryMode: side?.secondaryMode ?? 'tactical',
        fixed: side?.secondaryMode === 'fixed' ? side.secondaries.map((card) => card.key) : [],
        disposition: answer(Boolean(side?.disposition)),
        maySetDisposition: settingUp && Boolean(side && side.dispositionChoices.length > 1),
        warlord: answer(!side || side.warlordChoices.length < 2 || Boolean(side.warlord)),
        maySetWarlord: settingUp && Boolean(side && side.warlordChoices.length > 1),
      }
    }),
    missionPack: view.settings.missionPackId === null ? 'none' : 'in',
    maySetMissionPack: settingUp,
    battlefield: answer(view.deploymentId !== null),
    maySetBattlefield: settingUp,
    attacker: answer(view.attackerId !== null),
    maySetAttacker: settingUp,
    problem: null,
    mayDeal: false,
    dealtFrom: null,
  }
}

/** Whether the table still scores by hand because its armies or missions aren't in, rather than because it plays no mission pack. */
export const scoredByHandForNow = (view: Pick<BattleView, 'settings'>) => view.settings.missionsLater === true

/** Said wherever the missions wait on an army's rules, which the Missions dialog loads again. */
export const RULES_FAILED = 'The armies’ rules didn’t load, so the mission cards can’t be dealt yet'

function missionsOwed(standing: BattleSetupStanding, table: readonly Side[], picksPrimary: boolean, primaryShared: boolean) {
  const named = (index: number) => sideName(table.find((side) => side.index === index) ?? { armies: [] })
  const undecided = standing.sides.find((side) => side.disposition === 'missing' && side.maySetDisposition)
  if (undecided) return `Choose the Force Disposition ${named(undecided.side)} plays`
  const leaderless = standing.sides.find((side) => side.warlord === 'missing')
  if (leaderless) return `Choose whose Warlord leads ${named(leaderless.side)}`
  if (primaryShared) return 'Agree on or roll for the primary your twist gives both sides'
  const short = standing.sides.find((side) => side.secondaryMode === 'fixed' && !picksPrimary && side.fixed.length < FIXED_SECONDARIES)
  if (short) return `${named(short.side)} still picks ${FIXED_SECONDARIES - short.fixed.length} of ${FIXED_SECONDARIES} fixed secondaries`
  if (picksPrimary && standing.sides.some((side) => side.missions === 'missing')) return 'Each side picks its primary'
  return undefined
}

/**
 * In the order the table fills it in; a battle that plays no mission pack is scored by hand for good, so
 * it asks for no missions, map or attacker.
 */
export function setupItems(
  view: SetupView,
  table: readonly Side[],
  {
    standing = setupStanding(view, table),
    battlefieldMoved = false,
    picksPrimary = false,
    primaryShared = false,
    handScoring = false,
    packProblem,
    rulesFailed = false,
    ticked,
    missionsTicked = true,
  }: {
    standing?: BattleSetupStanding
    /** The layout chosen has since moved to another deployment, so it has to be chosen again. */
    battlefieldMoved?: boolean
    /** Each side picks its primary itself, as on Combat Patrol. */
    picksPrimary?: boolean
    primaryShared?: boolean
    /** This device chose to keep scoring by hand, so missions that could be dealt are nothing left to do. */
    handScoring?: boolean
    /** Why the pack chosen can't be played by this table, as Combat Patrol by a team. */
    packProblem?: string
    /** An army's rules didn't load, which hold the stratagems its cards are recorded with. */
    rulesFailed?: boolean
    /** Whether a player ticked a deployment step off; without it, as for a reader with no seat, none is listed. */
    ticked?: (step: DeployStep) => boolean
    /** Whether a player ticked the missions off; a reader with no seat is told only whether anything is owed. */
    missionsTicked?: boolean
  } = {},
): SetupItem[] {
  const settingUp = view.status === 'setup'
  const forNow = scoredByHandForNow(view)
  if (view.status === 'finished') return []
  const yours = table.find((side) => side.isViewer)
  const viewerSide = yours?.index ?? 0
  const seats: SetupItem[] = [viewerSide, 1 - viewerSide].flatMap((side) => {
    const held = standing.seats.filter((seat) => seat.side === side)
    const armies = held.flatMap(({ playerId, army }): SetupItem[] =>
      playerId ? [{ id: `army-${playerId}`, kind: 'army', side, playerId, done: army === 'in' }] : [],
    )
    const open = held.filter((seat) => seat.playerId === null).length
    const duel = !view.settings.teamBattle
    // An ally or a team's opponents bring their armies as they join, and a reader with no side, as a
    // referee, has no opponent.
    const place: SetupItem[] =
      open || (duel && yours && side !== viewerSide) ? [{ id: `place-${side}`, kind: 'place', side, done: !open }] : []
    const unseated: SetupItem[] =
      open && duel ? [{ id: `army-open-${side}`, kind: 'army', side, done: false, waits: 'Once your opponent is in' }] : []
    return side === viewerSide ? [...armies, ...place] : [...place, ...armies, ...unseated]
  })
  const armed = standing.seats.every((seat) => seat.army === 'in')
  const packed = standing.missionPack === 'in'
  const matchup = battleMatchupIds(view).length > 0
  const owed = armed
    ? (packProblem ??
      (rulesFailed ? RULES_FAILED : undefined) ??
      missionsOwed(standing, table, picksPrimary, primaryShared) ??
      standing.problem?.message)
    : undefined
  // Before the first turn the cards are recorded as soon as nothing is owed, ticked off or not; a battle under way asks before it deals them.
  const missions: SetupItem[] = !packed
    ? []
    : armed
      ? [{ id: 'missions', kind: 'missions', done: settingUp ? !owed && missionsTicked : handScoring, ...(owed ? { owed } : {}) }]
      : settingUp
        ? [{ id: 'missions', kind: 'missions', done: false, waits: 'Once both armies are in' }]
        : []
  const shared: SetupItem[] = packed
    ? [
        {
          id: 'battlefield',
          kind: 'battlefield',
          done: standing.battlefield === 'in' && !battlefieldMoved,
          ...(matchup ? {} : { waits: armed ? 'Once the missions are settled' : 'Once both armies are in' }),
        },
        {
          id: 'attacker',
          kind: 'attacker',
          done: standing.attacker === 'in',
          ...(standing.sides.every((side) => side.captainId) ? {} : { waits: 'Once your opponent is in' }),
        },
      ]
    : []
  if (settingUp) {
    const known = deployStepsFor(table)
    // A step the armies to come may still need holds its place, so bringing one never makes the list longer.
    const steps = DEPLOY_STEPS.flatMap((step): SetupItem[] => {
      if (!ticked) return []
      if (known.includes(step)) return [{ id: step, kind: step, done: ticked(step) }]
      return armed ? [] : [{ id: step, kind: step, done: false, waits: 'Once the armies are in' }]
    })
    return [...seats, ...missions, ...shared, ...steps]
  }
  // In play only what is still open shows. A battle dealt from the start has its armies and missions, and may lack the rest.
  const recordable = { battlefield: standing.maySetBattlefield, attacker: standing.maySetAttacker }
  return [...(forNow ? [...seats, ...missions] : []), ...shared.filter((item) => recordable[item.kind as keyof typeof recordable])].filter(
    // Missions the table chose not to deal are nothing left to do, and stay there to be dealt later.
    (item) => !item.done || item.kind === 'missions',
  )
}

export const leftToSetUp = (items: readonly SetupItem[]) => items.filter((item) => !item.done).length

export const nextItem = (items: readonly SetupItem[]) => items.find((item) => !item.done && !item.waits)
