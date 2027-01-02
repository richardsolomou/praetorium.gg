import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { createContext, useContext, useEffect } from 'react'
import { toast } from 'sonner'
import type { Command, SetupTick } from '../../../../core/battle'
import { type DeployStep, SETUP_STEP_MAX } from '../../../../core/battleLimits'
import {
  allowsFactionOnly,
  armyPointsFor,
  GAME_SIZES,
  pointsLabel,
  rosterBattleFormat,
  sharedSidePoints,
  shortSides,
  teamArmyProblems,
} from '../../../../core/battleFormat'
import { openPlaces, stillFilling } from '../../../../core/battleSeats'
import type { BattleView } from '../../../../core/battleView'
import { uniqueBy } from '../../../../core/collections'
import { sameMissionId } from '../../../../core/legacyIds'
import { isPracticeSeat } from '../../../../core/newBattle'
import { removeBattlePlayer } from '../../../functions'
import { battleCommandsSettled } from '../../../pendingWrites'
import { errorMessage } from '../../../queryClient'
import { battleQuery, gameReferencesQuery } from '../../../queries'
import { type Army, type Side, sideName, unitless } from '../../../sides'
import { useStoredValue, writeStoredValue } from '../../../storedValue'
import { useHistoryDialog } from '../../../useHistoryDialog'
import { armyRulesRequest, useArmyRules } from '../sideRules'
import { choiceStands, type SendCommand } from '../useCommand'
import { useUpdatedBattlefield } from './Battlefield'
import { refreshTable, playsEverySide, useDraft, useInvitePlayersInstead, usePlayEverySide, useShareBattle } from './OpponentStep'
import { patrolPlayable, usePatrolPack } from './patrol'
import type { Configure } from './configure'
import { leftToSetUp, nextItem, scoredByHandForNow, setupItems, setupStanding } from './setupItems'

/** How often the page asks whether someone has joined an open place, as joining adds a command only when it fills in the group. */
const JOIN_POLL_MS = 3_000

/** Holds, per battle and device, that the player chose to keep scoring by hand although the missions could be dealt. */
const handScoringKey = (token: string) => `praetorium.hand-scoring.${token}`

/** Whether this reader picks the list for an army this device plays, outside a sealed event. */
export const canChooseFor = (view: Pick<BattleView, 'sealedEventToken'>, army: Army) => !view.sealedEventToken && army.played

export type BattleSetup = ReturnType<typeof useBattleSetup>

const SetupContext = createContext<BattleSetup | null>(null)
export const BattleSetupProvider = SetupContext.Provider
/** The battle's setup, or null outside a battle page that offers it, as the sample battle's. */
export const useSetup = () => useContext(SetupContext)

/** Without `send`, as for a reader with no seat, it only reads. */
export function useBattleSetup({
  view,
  table,
  send,
  pending = false,
}: {
  view: BattleView
  table: Side[]
  send?: SendCommand
  pending?: boolean
}) {
  const { token, settings } = view
  const settingUp = view.status === 'setup'
  const byHand = scoredByHandForNow(view) && view.status === 'playing'
  const active = settingUp || byHand
  const queryClient = useQueryClient()
  const { data: references, isPending: loadingReferences } = useQuery(gameReferencesQuery())
  const standing = setupStanding(view, table)
  const battlefieldMoved = Boolean(useUpdatedBattlefield(view)) && settingUp
  // A battle scored by hand for now still answers to its pack, which reads as none while `manual` holds.
  const packSettings = { ...settings, manual: false }
  const patrol = usePatrolPack(packSettings)
  const pack = references?.packs.find((candidate) => candidate.id === settings.missionPackId)
  /** None is a choice, scoring by hand, so a pack whose name hasn't loaded never reads as it. */
  const packName =
    settings.missionPackId === null ? 'None' : ((pack ?? patrol)?.name ?? (loadingReferences ? 'Loading…' : 'Name unavailable'))
  const twists = pack?.twists ?? []
  const twist = twists.find((entry) => sameMissionId(entry.id, settings.twistId))
  // A battle set up before Praetorium applied twists keeps the primaries it was played with until setup is changed.
  const replacement = settings.twistPrimaries ? twist?.replacesPrimary : undefined
  const primaryShared =
    replacement?.with === 'shared' && !replacement.candidates.some((candidate) => sameMissionId(candidate, settings.twistPrimaryId))
  const handScoring = useStoredValue(handScoringKey(token)) !== null
  const packProblem =
    patrol && !patrolPlayable(settings)
      ? `${patrol.name} is played one army against one, outside King of the Colosseum. Choose another mission pack`
      : undefined
  // Cards already recorded need nothing more from the rules.
  const failedRules = useArmyRules(
    // Each asked for once, as both sides may field the same Detachments.
    uniqueBy(
      table.flatMap((side) => side.armies.flatMap((army) => army.roster ?? [])),
      (roster) => JSON.stringify([armyRulesRequest(roster), Boolean(roster.frozenRules)]),
    ),
  ).filter((result) => result.isError && !result.data)
  const rulesFailed = active && standing.scoring !== 'dealt' && failedRules.length > 0
  const items = setupItems(view, table, {
    standing,
    battlefieldMoved,
    picksPrimary: Boolean(patrol),
    primaryShared,
    handScoring,
    packProblem,
    rulesFailed,
    ticked: send ? (step) => Boolean(view.deployTicked?.[step]) : undefined,
    missionsTicked: send ? Boolean(view.missionsTicked) : undefined,
  })

  const open = openPlaces(view)
  const openCount = settingUp ? open[0] + open[1] : 0
  // A draft is listed once its table fills, and joining or leaving changes who sees its link, so either reads it again.
  const { data: draft } = useDraft(token, `${stillFilling(view)}:${view.players.length}`, settingUp && Boolean(send))
  useEffect(() => {
    if (!send || !openCount) return
    // Skipped while this device is sending, so the answer it is waiting for isn't replaced by an older read.
    const timer = setInterval(() => {
      if (!battleCommandsSettled(token)) void queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey })
    }, JOIN_POLL_MS)
    return () => clearInterval(timer)
  }, [send, openCount, queryClient, token])

  const configure: Configure = (change, then) => {
    // Every battle set up from here plays its twist's primaries; one set up before keeps the primaries it was played with.
    const kept = {
      limit: settings.sizeFromRosters ? null : settings.limit,
      missionPackId: settings.missionPackId,
      terrainLayoutId: settings.terrainLayoutId,
      twistId: settings.twistId,
      twistPrimaries: true,
      twistPrimaryId: settings.twistPrimaryId ?? null,
      teamBattle: settings.teamBattle,
      playerCount: settings.playerCount,
      // A 2v1 pair shares the battle size, so an older battle's points per army go once the table changes its format.
      armyPoints: settingUp && settings.playerCount === 3 && !view.sealedEventToken ? null : (settings.armyPoints ?? null),
      ...(settings.sharedArmyPoints ? { sharedArmyPoints: true } : {}),
      // A battle under way keeps how it reads its size, as only its missions may change.
      ...(settingUp || settings.sizeFromSides ? { sizeFromSides: true } : {}),
      clockLimitMinutes: settings.clockLimitMinutes ?? null,
      // A battle its table set to be scored by hand for good stays so through every other change; choosing a pack ends it.
      ...(settingUp && settings.manual && !change.missionPackId ? { manual: true } : {}),
    }
    send?.({ kind: 'configure-battle', ...kept, ...change }, then ? { complete: (appended) => appended && then() } : undefined)
  }

  // Whoever plays every side holds an ally place they add too, and gives one up by leaving it before closing it.
  const playingAll = Boolean(settings.places) && playsEverySide(view)
  const refresh = () => refreshTable(queryClient, token)
  const said = { onError: (error: Error) => toast.error(errorMessage(error)) }
  const fill = usePlayEverySide(token)
  const share = useShareBattle(token)
  const giveBack = useInvitePlayersInstead(view, refresh)
  // The places are the table's to change only while it is set up through them, never in a sealed event.
  const changePlaces =
    settings.places && send && settingUp && !view.sealedEventToken
      ? (places: [number, number], then?: () => void) => {
          const players = places[0] + places[1]
          // Two allies facing one player share their side's points; a doubles army brings half.
          configure(
            { places, playerCount: players as 2 | 3 | 4, teamBattle: players > 2, armyPoints: null, sharedArmyPoints: players === 3 },
            then,
          )
        }
      : null
  const fillPlayed = (places: [number, number]) => {
    if (playingAll && places.some((count, side) => count > settings.places![side]!)) fill.mutate(undefined, said)
  }
  const dropPlace = useMutation({
    mutationFn: async ({ places, playerIds }: { places: [number, number]; playerIds: string[] }) => {
      for (const playerId of playerIds) await removeBattlePlayer({ data: { token, playerId } })
      await queryClient.invalidateQueries({ queryKey: battleQuery(token).queryKey })
      changePlaces?.(places, () => fillPlayed(places))
    },
    ...said,
  })
  /** Until the battle starts its creator gives the places they play back to the link, or takes a joined player out. */
  const releasing = Boolean(settings.places) && Boolean(send) && settingUp && !view.sealedEventToken && view.viewerId === view.creatorId
  const played = view.players.filter((player) => !player.isViewer && isPracticeSeat(player)).length

  const [dialog, openDialog, closeDialog] = useHistoryDialog('battle-setup')
  const [, chooseRoster] = useHistoryDialog('choose-roster')
  const [, chooseFactionOnly] = useHistoryDialog('faction-only-army')

  const choosable = (playerId: string) => {
    const army = table.flatMap((side) => side.armies).find((candidate) => candidate.playerId === playerId)
    const seat = standing.seats.find((candidate) => candidate.playerId === playerId)
    return Boolean(send && army && seat?.mayTakeArmy && canChooseFor(view, army))
  }
  const armed = standing.seats.every((seat) => seat.army === 'in')
  const matched =
    table.length === 2 && standing.sides.every((side) => side.mission ?? table.find(({ index }) => index === side.side)?.mission)
  const owed = items.find((item) => item.kind === 'missions')?.owed
  /*
   * A shared answer pressed while every seated device writes the settled cards would come back stale, and
   * a battle begun then would start scored by hand, so both wait.
   */
  const dealing =
    settingUp &&
    Boolean(send) &&
    armed &&
    standing.missionPack === 'in' &&
    !owed &&
    matched &&
    Boolean(references) &&
    standing.scoring !== 'dealt'

  const armyProblem = armed ? teamArmyProblems(view)[0] : undefined
  const sideProblem = (index: number) => {
    if (!active) return undefined
    if (armyProblem?.side === index)
      return armyProblem.code === 'allies-mismatch'
        ? 'Choose lists saved to the same points total.'
        : sharedSidePoints(view, index) !== null
          ? `Allies spend more than their ${pointsLabel(sharedSidePoints(view, index)!)}.`
          : `An army spends more than its ${pointsLabel(armyPointsFor(view, index)!)}.`
    // A faction-only army stays at a table that no longer takes one, until a saved list replaces it; a
    // sealed event's lists drop their saved IDs, so a sealed list with no units is never one.
    if (allowsFactionOnly(view) || view.sealedEventToken || !table.find((side) => side.index === index)?.armies.some(unitless))
      return undefined
    return settings.teamBattle ? 'Every army in a team battle needs a list.' : 'Choose a saved list for this battle.'
  }

  /** Whose lists set the battle's size and who plays short of it, or what stops them setting one. */
  const sizeNote = (() => {
    const format = rosterBattleFormat(view)
    if (settings.limit === null) {
      if (!armed) return undefined
      if (format.problem === 'manual') return { text: 'Choose a size for text-only armies.', problem: true }
      return {
        text:
          format.problem === 'unsupported'
            ? `A side’s lists add up past the biggest battle size, ${pointsLabel(GAME_SIZES.at(-1)!.limit)}. Choose smaller lists.`
            : 'Choose lists that make one battle size, or name the size here.',
        problem: true,
      }
    }
    const short = shortSides(view)[0]
    const shortSide = short && table.find((side) => side.index === short.side)
    if (short && shortSide) return { text: `${sideName(shortSide)} brings ${pointsLabel(short.points)} and plays short.`, problem: false }
    return undefined
  })()

  return {
    view,
    table,
    sizeNote,
    standing,
    items,
    /** Both players see it at once, and presses follow each other as fast as units go down, so it holds up no other control. */
    tick: (part: DeployStep, done: boolean, unit?: SetupTick['unit']) =>
      send?.(
        { kind: 'set-setup-checked', step: SETUP_STEP_MAX, checked: done, tick: { part, ...(unit ? { unit } : {}) } },
        { blocking: false },
      ),
    tickMissions: (done: boolean) =>
      send?.({ kind: 'set-setup-checked', step: SETUP_STEP_MAX, checked: done, missions: true }, { blocking: false }),
    settingUp,
    byHand,
    active: active || items.length > 0,
    left: leftToSetUp(items),
    /** The first part this reader can fill in now, which the page marks; another player's army is theirs to choose. */
    next: send ? nextItem(items.filter((item) => item.kind !== 'army' || !item.playerId || choosable(item.playerId))) : undefined,
    readOnly: !send,
    send,
    pending,
    busy: pending || dealing || share.isPending || fill.isPending || dropPlace.isPending || giveBack.isPending,
    dealing,
    /** Whether the armies and pack in now make missions at all; a pasted list or an unprinted matchup makes none. */
    matched,
    references,
    pack,
    packName,
    loadingReferences,
    patrol,
    packProblem,
    retryRules: rulesFailed ? () => failedRules.forEach((result) => void result.refetch()) : undefined,
    twists,
    primaryShared,
    battlefieldMoved,
    /** Whether the battle as last answered already holds what the command asked for, whoever recorded it. */
    stands: (command: Command) => {
      const held = queryClient.getQueryData(battleQuery(token).queryKey)
      return held?.kind === 'battle' && choiceStands(held.view, command)
    },
    configure,
    handScoring,
    keepHandScoring: (keep: boolean) => writeStoredValue(handScoringKey(token), keep ? 'yes' : null),
    open,
    openCount,
    draft,
    playingAll,
    fill,
    share,
    shareNow: () => {
      if (!draft?.invite) share.mutate(undefined, said)
      openDialog('opponent-link')
    },
    trackHere: () => fill.mutate(undefined, { ...said, onSuccess: () => posthog.capture('battle_both_sides_played') }),
    refresh,
    sideProblem,
    mayChoose: (army: Army) => choosable(army.playerId),
    mayChooseFactionOnly: (army: Army) =>
      choosable(army.playerId) && Boolean(standing.seats.find((seat) => seat.playerId === army.playerId)?.mayTakeFactionOnly),
    chooseRoster,
    chooseFactionOnly,
    /** Changes how many play on each side; nothing where that would close a place somebody has joined. */
    changeFormat: (places: [number, number]) => {
      if (!changePlaces) return undefined
      const leaving: string[] = []
      for (const [side, count] of places.entries()) {
        if (count >= settings.places![side]! || open[side]) continue
        const seat = playingAll ? view.players.findLast((player) => player.side === side && isPracticeSeat(player)) : undefined
        if (!seat) return undefined
        leaving.push(seat.id)
      }
      return leaving.length ? () => dropPlace.mutate({ places, playerIds: leaving }) : () => changePlaces(places, () => fillPlayed(places))
    },
    // All of them go back together, so no table mixes played and invited places.
    inviteInstead: (side: number) =>
      releasing && view.players.some((player) => player.side === side && !player.isViewer && isPracticeSeat(player))
        ? { label: played > 1 ? 'Invite players instead' : 'Invite a player instead', run: () => giveBack.mutate(undefined, said) }
        : undefined,
    mayRemovePlayer: (playerId: string) => {
      const player = releasing ? view.players.find((candidate) => candidate.id === playerId) : undefined
      return Boolean(player && !player.isViewer && !isPracticeSeat(player))
    },
    dialog,
    openDialog,
    closeDialog,
  }
}
