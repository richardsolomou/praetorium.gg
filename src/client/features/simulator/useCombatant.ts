import { currentStratagemId } from '../../../core/legacyStratagemIds'
import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import type { FormatRuleId, OptionalRuleId } from '../../../core/battle'
import type { RosterPick, VsPick } from '../../../core/roster'
import { combatAtHealth, lineSurvivors } from '../../../core/combatSurvivors'
import type { CombatCarrier } from '../../../core/combatLoadout'
import { BATTLE_PICK, combatDamageStateSelections, combatRuleSelections, withBattlePicks } from '../../../core/combatRules'
import { standaloneSnapshot } from '../../../core/combatantSnapshot'
import { hasUnloadedMember } from './attachmentProblems'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import { combatLoadoutsQuery, combatantDatasheetQuery, factionQuery, priceQuery } from '../../queries'
import type { SessionRosterSource, SessionSide } from './simulatorSession'
import type { RosterOwner } from './rosterOwners'
import type { frozenFaction } from '../../../shared/frozenArmyRules'
import { useSettled } from '../../useSettled'
import { useStableValue } from '../../useStableValue'
import { survivingUnits } from '../rosters/builder/pricePlaceholder'
import type { KeyedPick } from '../rosters/rosterPicks'
import { draftModels, pickEditor, usePicks } from '../rosters/builder/usePicks'
import { attachedHost, attachedUnit, attachmentHost, withoutUnit } from '../../../core/attachedUnits'
import { inactivePicks, joinedHalf, unitPick, unitPicks } from './battleUnits'
import { restoreWeaponPreferences, storeWeaponPreferences, type PreferenceMember, type StoredWeaponPreferences } from './combatPreferences'

export type CombatRoster = {
  catalogueId: string
  detachmentIds: readonly string[]
  disposition: string | null
  limit: number
  picks: readonly RosterPick[]
  /** The place of the unit it fields: in a battle, in `battle.units`, elsewhere in `picks` (`unitPick`). */
  pickIndex: number
  waivedRules: readonly FormatRuleId[]
  borrowedDetachmentId: string | null
  optionalRules: readonly OptionalRuleId[]
  /** The roster a side came from, so the side keeps it through other changes and, when a link can name it, its link reopens it. */
  saved?: { source: SessionRosterSource; name: string }
  /** Fields only the unit at `pickIndex`, with what is attached to it, when a comparison would take the whole roster. */
  only?: boolean
  /** Whose list this is, when a comparison fields more than one roster on a side. */
  owner?: RosterOwner
  battle?: {
    /** The army's units, each at its pick's place, with the second half of each split one after them. */
    units: {
      available: boolean
      key: string
      name: string
      models: number
      startingModels: number
      damage: number
      wounds?: number
      /** Which of the unit's models still stand, where the battle records them by kind, and the wargear its lines were drawn from. */
      lines?: { name: string; models: number; alive: number }[]
      wargear?: { name: string; count: number }[]
      /** The options of its army-wide rules the battle recorded for the unit, by rule, which those rules start on. */
      picks?: Readonly<Record<string, readonly string[]>>
      /** Set on both halves of a split unit: the pick they were fielded from, and this half's points. */
      split?: { pickIndex: number; points: number }
      /** The place of the half this unit joined, where the unit it joined was split. */
      joins?: number
    }[]
    /** A retired rules version's army names the faction its battle froze, which the catalogue no longer answers for. */
    faction?: ReturnType<typeof frozenFaction>
    /**
     * The battle and seat whose army this is, and the attachment shown (`rosterSeq`), whose units the server answers as
     * the battle froze them. It changes only with the list, so a battle's scoring never restarts a comparison.
     */
    army?: { token: string; playerId: string; rosterSeq: number }
  }
}

const STRATAGEM = 'stratagem:'
/** Rule choices a link or recent matchup saved, with a Stratagem saved by its Game Datacards ID read as its current one. */
const currentRules = (rules: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(rules).map(([key, value]) => [
      key.startsWith(STRATAGEM) ? `${STRATAGEM}${currentStratagemId(key.slice(STRATAGEM.length))}` : key,
      value,
    ]),
  )

/**
 * The picks as the simulator fields them: a custom unit's abilities are simulator rules (`customAbilityRules`), which the
 * priced picks leave out (`pricedCustom`), so a pick with any takes its whole customisation from `annotated`.
 */
export const fieldedPicks = (positioned: readonly RosterPick[], annotated: readonly RosterPick[]): RosterPick[] =>
  positioned.map((pick, at) => {
    const whole = annotated[at]?.custom
    return whole?.abilities?.length ? { ...pick, custom: whole } : pick
  })

/** `initial` restores a standalone side from a shared link; a roster side starts from its roster. */
export function useCombatant(roster?: CombatRoster, initial?: SessionSide | null) {
  const [catalogueId, setCatalogueId] = useState(roster?.catalogueId ?? initial?.catalogueId ?? '')
  const [selectedIndex, selectRosterUnit] = useState(roster?.pickIndex ?? 0)
  // A unit destroyed while the battle simulator is open hands the side back to the battle's choice.
  const chosenIndex = roster?.battle?.units[selectedIndex]?.available === false ? roster.pickIndex : selectedIndex
  // Picks are keyed by position when seeded, so restored rule choices belong to the restored pick's identity.
  const [selectedRules, setSelectedRules] = useState<Record<string, Record<string, number>>>(() =>
    initial
      ? {
          [`${initial.pick.catalogueId ?? initial.catalogueId}:${roster?.pickIndex ?? 0}:${initial.pick.entryId}`]: currentRules(
            initial.rules,
          ),
        }
      : {},
  )
  const [initialPreferences] = useState(initial?.preferences ?? {})
  const [selectedPreferences, setSelectedPreferences] = useState<StoredWeaponPreferences | null>(null)
  const [health, setHealth] = useState<Record<string, { models: number; damage: number }>>({})
  const [allocations, setAllocations] = useState<Record<string, CombatCarrier[]>>({})
  // Which of them a split unit's half is joined by depends on the half chosen.
  const rosterPicks = roster && unitPicks(roster, chosenIndex)
  const picks = usePicks(
    rosterPicks ??
      (initial ? [initial.pick, ...(initial.attached ?? []).map((pick) => ({ ...pick, attachedTo: pick.attachedTo ?? 0 }))] : []),
  )
  // An attached unit is fielded from its bodyguard, so a leader's own roster entry opens the whole unit the same way.
  const chosenPick = roster ? unitPick(roster, chosenIndex) : chosenIndex
  const pickIndex = attachmentHost(picks.positioned, chosenPick)
  /** Where the unit at `pickIndex` stands in the battle, which only a split unit's second half has apart from its pick. */
  const unitIndex = pickIndex === chosenPick ? chosenIndex : ((roster && joinedHalf(roster, chosenIndex)) ?? pickIndex)
  const battleMemberAt = (index: number) => roster?.battle?.units[index === pickIndex ? unitIndex : index]
  const battlePicks = useStableValue(roster?.battle ? rosterPicks! : null)
  const { resetPicks } = picks
  useEffect(() => {
    if (battlePicks) resetPicks(battlePicks)
  }, [battlePicks, resetPicks])
  const [chosenDetachments, setChosenDetachments] = useState({
    catalogueId: initial?.catalogueId,
    ids: initial?.detachmentIds ?? NO_DETACHMENTS,
  })
  // Detachments belong to a faction; picking another faction's unit leaves them behind.
  const detachmentIds = roster?.detachmentIds ?? (chosenDetachments.catalogueId === catalogueId ? chosenDetachments.ids : NO_DETACHMENTS)
  const frozenFaction = roster?.battle?.faction
  const factionDetail = useQuery({ ...factionQuery(catalogueId), enabled: Boolean(catalogueId) && !frozenFaction })
  const detachmentOptions = frozenFaction?.detachments ?? factionDetail.data?.detachments
  // A lone unit has no list to set a battle size, so it is priced and limited as Strike Force.
  const limit = roster?.limit ?? 2000
  // Settled together, so a pick's whole customisation stays beside its priced shape.
  const settledPicks = useSettled(
    useMemo(() => ({ positioned: picks.positioned, annotated: picks.annotated }), [picks.positioned, picks.annotated]),
  )
  const settled = settledPicks.positioned
  // Its price still reads the priced picks alone.
  const fielded = useMemo(() => fieldedPicks(settled, settledPicks.annotated), [settled, settledPicks.annotated])
  const pick = picks.positioned[pickIndex]
  const faction = pick?.catalogueId ?? catalogueId
  const entryId = pick?.entryId
  const identityOf = (unit: number) => {
    const index = roster ? unitPick(roster, unit) : unit
    const key = index === unit ? picks.picks[index]?.key : unit
    return `${picks.positioned[index]?.catalogueId ?? catalogueId}:${key}:${picks.positioned[index]?.entryId}`
  }
  const identityAt = (index: number) => identityOf(index === pickIndex ? unitIndex : index)
  const identity = identityAt(pickIndex)
  const healthKey = (index: number) => {
    const member = battleMemberAt(index)
    return member ? JSON.stringify([identityAt(index), member.models, member.damage]) : identityAt(index)
  }
  const price = useQuery({
    ...priceQuery(
      catalogueId,
      detachmentIds,
      roster?.disposition ?? null,
      limit,
      settled,
      roster?.waivedRules,
      roster?.borrowedDetachmentId,
      roster?.optionalRules,
    ),
    enabled: Boolean(catalogueId && settled.length),
    placeholderData: (previous, query) => {
      if (!previous) return undefined
      if (previous.units.length === picks.positioned.length) return previous
      if (query?.queryKey[1] !== catalogueId) return undefined
      const kept = survivingUnits(query.queryKey.at(-1), picks.positioned)
      return kept?.[pickIndex] === undefined ? undefined : { ...previous, units: kept.map((index) => previous.units[index]!) }
    },
  })
  const unit = price.data?.units[pickIndex]
  const currentUnit = unit?.entryId === entryId
  const sheets = useQuery({
    ...combatantDatasheetQuery(
      catalogueId,
      entryId ?? '',
      detachmentIds,
      fielded,
      pickIndex,
      roster?.battle && inactivePicks(roster),
      // A battle's army is a fielded list, which the server reads through the history reader as it reads the freeze.
      roster?.battle?.army ? {} : false,
      roster?.battle?.army,
    ),
    enabled: Boolean(entryId && entryId === settled[pickIndex]?.entryId),
    placeholderData: (previous, query) => (query?.queryKey[5] === pickIndex ? previous : undefined),
  })
  // A battle fields frozen loadouts, so there is nothing to choose between.
  const loadoutContext =
    !roster?.battle && entryId && entryId === settled[pickIndex]?.entryId ? { catalogueId, detachmentIds, picks: fielded, pickIndex } : null
  const loadouts = useQuery({
    ...combatLoadoutsQuery(loadoutContext ?? { catalogueId: '', detachmentIds: [], picks: [], pickIndex: 0 }),
    enabled: Boolean(loadoutContext),
    placeholderData: (previous, query) => (query?.queryKey[4] === pickIndex && query.queryKey[1] === catalogueId ? previous : undefined),
  })
  const battleUnit = battleMemberAt(pickIndex)
  // An attached unit is one unit, so its members' copies of a rule all start on its host's recorded options.
  const recorded = useStableValue(battleUnit?.picks)
  const ruled = useMemo(
    () => ({
      rules: withBattlePicks(sheets.data?.rules ?? [], recorded),
      companions: (sheets.data?.companions ?? []).map((member) => withBattlePicks(member.rules, recorded)),
    }),
    [sheets.data, recorded],
  )
  const currentHealth = health[healthKey(pickIndex)] ?? battleUnit
  const models = currentHealth?.models ?? (pick && draftModels(pick, currentUnit ? unit : undefined)) ?? unit?.size.models ?? 0
  const damage = currentHealth?.damage ?? 0
  const allocationKey = JSON.stringify([identity, models, sheets.data?.carriers])
  const liveUnit =
    sheets.data && battleUnit
      ? combatAtHealth(
          { sheet: sheets.data.selected, models: sheets.data.models, carriers: sheets.data.carriers },
          { models, startingModels: battleUnit.startingModels, damage },
          allocations[allocationKey] ?? battleSurvivors(sheets.data.carriers, battleUnit, models),
        )
      : null
  const survivors = sheets.data ? (liveUnit ? (liveUnit.allocationRequired ? null : liveUnit.carriers) : sheets.data.carriers) : null
  const memberHealth = (index: number) => ({
    models: health[healthKey(index)]?.models ?? battleMemberAt(index)?.models ?? 0,
    damage: health[healthKey(index)]?.damage ?? battleMemberAt(index)?.damage ?? 0,
    wounds: battleMemberAt(index)?.wounds,
  })
  const ruleSelections: Record<string, number> = Object.assign(
    combatDamageStateSelections(sheets.data?.rules ?? [], memberHealth(pickIndex)),
    ...(sheets.data?.companions ?? []).map((member) => combatDamageStateSelections(member.rules, memberHealth(member.pickIndex))),
    selectedRules[identity],
  )
  const selections = combatRuleSelections([...ruled.rules, ...ruled.companions.flat()], ruleSelections)
  const { rules: allRules, choices: ruleChoices, active, appliedDefenceSources } = selections
  const activeRules = active(ruled.rules)
  const companions = (sheets.data?.companions ?? []).map((member, at) => {
    const battleMember = battleMemberAt(member.pickIndex)
    const memberModels = health[healthKey(member.pickIndex)]?.models ?? battleMember?.models ?? member.models
    const memberKey = JSON.stringify([identityAt(member.pickIndex), memberModels, member.carriers])
    const projected = {
      sheet: member.selected,
      bodyguard: picks.positioned[member.pickIndex]?.attachedTo === undefined,
      models: memberModels,
      startingModels: member.models,
      damage: health[healthKey(member.pickIndex)]?.damage ?? battleMember?.damage ?? 0,
      carriers: member.carriers,
      allocationRequired: false,
      rules: active(ruled.companions[at]!),
      appliedDefenceSources: appliedDefenceSources(member.rules),
    }
    return battleMember
      ? combatAtHealth(
          projected,
          { models: memberModels, startingModels: battleMember.startingModels, damage: projected.damage },
          allocations[memberKey] ?? battleSurvivors(member.carriers, battleMember, memberModels),
        )
      : projected
  })
  const ready = Boolean(
    currentUnit &&
    sheets.data?.selected &&
    picks.positioned === settled &&
    !price.isFetching &&
    !sheets.isFetching &&
    !price.isPlaceholderData &&
    !sheets.isPlaceholderData &&
    !price.isError &&
    !sheets.isError,
  )
  const preferenceMembers = useStableValue<PreferenceMember[]>(
    [pickIndex, ...attachedUnit(picks.positioned, pickIndex).filter((index) => roster?.battle?.units[index]?.available !== false)].map(
      (index) => ({
        identity: identityAt(index),
        pickIndex: index,
        profileIds:
          (index === pickIndex
            ? sheets.data?.selected
            : sheets.data?.companions.find((member) => member.pickIndex === index)?.selected
          )?.profiles.map((profile) => profile.id) ?? [],
      }),
    ),
  )
  const preferenceKey = JSON.stringify(preferenceMembers)
  const preferenceRoster = useStableValue([
    ...picks.picks.map((_, index) => identityOf(index)),
    ...(roster?.battle?.units ?? []).flatMap((_, index) => (index < picks.picks.length ? [] : [identityOf(index)])),
  ])
  const weaponPreferences = useMemo(
    () => (selectedPreferences ? restoreWeaponPreferences(selectedPreferences, preferenceMembers, ready) : initialPreferences),
    [selectedPreferences, preferenceMembers, initialPreferences, ready],
  )
  // Lets a late update from a unit that has since changed find out that it is stale.
  const preferenceContext = useRef({ key: preferenceKey, ready })
  useLayoutEffect(() => {
    preferenceContext.current = { key: preferenceKey, ready }
  }, [preferenceKey, ready])
  const invalidatedPreferences =
    ready &&
    selectedPreferences !== null &&
    preferenceMembers.reduce((count, member) => count + Object.keys(selectedPreferences[member.identity]?.choices ?? {}).length, 0) >
      Object.keys(weaponPreferences).length
  const setWeaponPreferences = useCallback(
    (update: SetStateAction<Record<string, string>>) => {
      if (!preferenceContext.current.ready || preferenceContext.current.key !== preferenceKey) return
      setSelectedPreferences((current) => {
        const identities = new Set(preferenceRoster)
        const retained = Object.fromEntries(Object.entries(current ?? {}).filter(([key]) => identities.has(key)))
        const preferences =
          typeof update === 'function'
            ? update(current ? restoreWeaponPreferences(current, preferenceMembers) : initialPreferences)
            : update
        const next = storeWeaponPreferences(retained, preferenceMembers, preferences)
        return JSON.stringify(next) === JSON.stringify(current) ? current : next
      })
    },
    [preferenceKey, preferenceMembers, preferenceRoster, initialPreferences],
  )
  useEffect(() => {
    if (ready) setWeaponPreferences((current) => current)
  }, [ready, setWeaponPreferences])
  // Kept while it reads the same, so the matchup worked out from it is not worked out again on every redraw of the page.
  const snapshot = useStableValue(
    !unit || !sheets.data?.selected
      ? null
      : !roster?.battle
        ? standaloneSnapshot(sheets.data, { picks: picks.positioned, pickIndex, models: unit.size.models }, selections)
        : {
            sheet: liveUnit?.sheet ?? sheets.data.selected,
            bodyguard: pick?.attachedTo === undefined,
            startingModels: battleUnit?.split ? battleUnit.startingModels : unit.size.models,
            models: battleUnit ? models : unit.size.models,
            damage,
            carriers: survivors ?? [],
            // An illegal pairing, such as a Support unit standing alone, is still worked out as set up: the card shows the broken rule.
            allocationRequired: !survivors || hasUnloadedMember(sheets.data.attachmentErrors),
            rules: activeRules,
            ruleChoices,
            appliedDefenceSources: appliedDefenceSources(sheets.data?.rules ?? []),
            companions,
          },
  )
  /** The unit as the server reads it for `estimateMatchup`; undefined for a battle's, which it reads as the battle froze it. */
  const request = useStableValue(
    roster?.battle || !entryId || entryId !== settled[pickIndex]?.entryId
      ? undefined
      : { catalogueId, entryId, detachmentIds: [...detachmentIds], picks: [...fielded], pickIndex, rules: selectedRules[identity] ?? {} },
  )
  return {
    request,
    catalogueId,
    faction,
    battleUnit,
    /** The battle army the unit is chosen from, and its place in it; `availablePicks` says which of its picks still have a unit. */
    fielded: roster?.battle && { picks: roster.picks, battle: roster.battle },
    unitIndex,
    availablePicks: roster?.battle && picks.positioned.map((_, index) => battleMemberAt(index)?.available ?? false),
    models,
    damage,
    survivors,
    allocationKey,
    setSurvivors: (carriers: CombatCarrier[]) => setAllocations((current) => ({ ...current, [allocationKey]: carriers })),
    setHealth: (update: Partial<{ models: number; damage: number }>) =>
      setHealth((current) => ({ ...current, [healthKey(pickIndex)]: { models, damage, ...update } })),
    roster: Boolean(roster),
    rosterName: roster?.saved?.name,
    frozenFaction,
    /** The battle's rules version retired and this device no longer holds it, so the unit cannot be shown. */
    retired: price.error instanceof RetiredRulesVersion || sheets.error instanceof RetiredRulesVersion,
    detachmentIds,
    /** Undefined while the faction is loading. */
    detachmentOptions,
    detachmentNames: detachmentIds.flatMap((id) => detachmentOptions?.find((option) => option.id === id)?.name ?? []),
    limit,
    selectDetachments: (ids: readonly string[]) => {
      if (!roster) setChosenDetachments({ catalogueId, ids })
    },
    pickIndex,
    pick,
    identity,
    picks,
    price,
    unit,
    sheets,
    ruleSelections,
    weaponPreferences,
    invalidatedPreferences,
    setWeaponPreferences,
    allRules,
    companions,
    companionSurvivors: (sheets.data?.companions ?? []).map((member, index) => ({
      pickIndex: member.pickIndex,
      original: member.carriers,
      selected: companions[index]!.allocationRequired ? null : companions[index]!.carriers,
      models: companions[index]!.models,
      allocationKey: JSON.stringify([identityAt(member.pickIndex), companions[index]!.models, member.carriers]),
    })),
    setAllocation: (key: string, carriers: CombatCarrier[]) => setAllocations((current) => ({ ...current, [key]: carriers })),
    selectRule: (id: string, choice: number) =>
      setSelectedRules((current) => {
        const { [id]: _replaced, ...others } = current[identity] ?? {}
        // A rule put back on the battle's pick follows the battle again, so no link or recent matchup saves it.
        return { ...current, [identity]: choice === BATTLE_PICK ? others : { ...others, [id]: choice } }
      }),
    ready,
    snapshot,
    /** Undefined while another loadout's options are still being built. */
    loadoutSpace: loadoutContext && !loadouts.isPlaceholderData ? loadouts.data : undefined,
    edit: pickEditor(
      picks.setPicks,
      { catalogueId, units: price.data?.units ?? [], repricing: price.isPlaceholderData },
      picks.allocateKey,
    ),
    selectRosterUnit,
    removeMember: (index: number) => {
      if (roster || !ready) return
      picks.setPicks((current) => {
        const removed = current[index]
        if (current.length < 2 || !removed) return current
        // A combatant is one unit, so whatever the removal leaves standing alone joins the unit that remains.
        const remaining = withoutUnit(current, removed.key)
        const host = remaining.find((member) => member.attachedTo === undefined) ?? remaining[0]!
        return remaining.map((member) =>
          member.attachedTo === undefined && member !== host ? { ...member, attachedTo: host.key } : member,
        )
      })
    },
    /** What a link needs to reopen this side in the standalone simulator: a saved roster's unit by position, anything else as a lone unit at full strength. */
    shared: shareable(
      roster,
      catalogueId,
      picks.picks[pickIndex],
      pickIndex,
      ruleSelections,
      weaponPreferences,
      picks.picks,
      detachmentIds,
      unitIndex,
    ),
    /** What recent simulations keep: `shared`, except that a roster only this simulator holds, such as an unsaved draft, is kept as a lone unit. */
    remembered: shareable(
      roster?.saved && 'local' in roster.saved.source ? undefined : roster,
      catalogueId,
      picks.picks[pickIndex],
      pickIndex,
      ruleSelections,
      weaponPreferences,
      picks.picks,
      detachmentIds,
    ),
    addAttachment: (attachmentId: string) => {
      const option = sheets.data?.attachmentOptions.find((candidate) => candidate.entryId === attachmentId)
      const host = picks.picks[pickIndex]
      if (roster || !ready || !option || !host || picks.picks.length >= 8) return
      const key = picks.allocateKey()
      // A unit only VS Data defines joins by the VS pick its option carries, as no catalogue tree builds it.
      const vs = option.vs ? { vs: option.vs } : {}
      if (option.kind === 'bodyguard') {
        picks.setPicks((current) =>
          current.length === 1 && current[0]?.key === host.key
            ? [
                { entryId: attachmentId, catalogueId: option.catalogueId, ...vs, key },
                { ...host, attachedTo: key },
              ]
            : current,
        )
        return
      }
      picks.setPicks((current) =>
        current.length >= 8 ||
        current.some((member) => member.entryId === attachmentId) ||
        !current.some((member) => member.key === host.key)
          ? current
          : [...current, { entryId: attachmentId, catalogueId: option.catalogueId, ...vs, attachedTo: host.key, key }],
      )
    },
    replaceAttachment: (index: number, replacementId: string) => {
      const option = sheets.data?.attachmentReplacements?.[index]?.find((candidate) => candidate.entryId === replacementId)
      if (roster || !ready || !option) return
      const member = picks.picks[index]
      if (!member || member.entryId === replacementId) return
      const key = picks.allocateKey()
      picks.setPicks((current) =>
        current.map((candidate) =>
          candidate.key === member.key
            ? {
                entryId: replacementId,
                catalogueId: option.catalogueId,
                ...(option.vs ? { vs: option.vs } : {}),
                attachedTo: member.attachedTo,
                key,
              }
            : candidate,
        ),
      )
    },
    /** `vs` is the pick a unit only VS Data defines is fielded by, as the simulator's shelf offers it. */
    selectUnit: (catalogue: string, id: string, vs?: VsPick) => {
      setCatalogueId(catalogue)
      setSelectedRules({})
      const key = picks.allocateKey()
      const chosen = { entryId: id, catalogueId: catalogue, ...(vs ? { vs } : {}), key }
      picks.setPicks((current) => {
        const host = current[pickIndex]
        if (!host) return [chosen]
        return current.map((member) =>
          member.key === host.key ? chosen : member.attachedTo === host.key ? { ...member, attachedTo: key } : member,
        )
      })
    },
  }
}

const NO_DETACHMENTS: readonly string[] = []

export type Combatant = ReturnType<typeof useCombatant>

function shareable(
  roster: CombatRoster | undefined,
  catalogueId: string,
  pick: KeyedPick | undefined,
  pickIndex: number,
  rules: Record<string, number>,
  preferences: Record<string, string>,
  picks: readonly KeyedPick[],
  detachmentIds: readonly string[],
  /** The unit's place in its battle, which only the open simulator keeps: a link opens the list as fielded, whole. */
  unitIndex = pickIndex,
): SessionSide | null {
  if (!catalogueId || !pick) return null
  const { key: _key, attachedTo: _attachedTo, note: _note, ...shared } = pick
  if (roster?.saved)
    return {
      catalogueId,
      pick: shared,
      rules,
      ...(Object.keys(preferences).length ? { preferences } : {}),
      roster: { ...roster.saved.source, pickIndex, ...(unitIndex === pickIndex ? {} : { unitIndex }) },
    }
  const members = picks.filter((member) => member !== pick && attachedHost(picks, member) === pick)
  const attached = members.map(({ key: _memberKey, attachedTo: host, ...member }) => {
    const joined = members.findIndex((other) => other.key === host)
    return joined < 0 ? member : { ...member, attachedTo: joined + 1 }
  })
  return {
    catalogueId,
    pick: shared,
    rules,
    ...(Object.keys(preferences).length ? { preferences } : {}),
    ...(attached.length ? { attached } : {}),
    ...(detachmentIds.length ? { detachmentIds: [...detachmentIds] } : {}),
  }
}

/** The battle's own record of who stands, while the simulator is still at the count the battle left the unit at. */
function battleSurvivors(carriers: readonly CombatCarrier[], unit: NonNullable<CombatRoster['battle']>['units'][number], models: number) {
  return unit.lines && models === unit.models ? lineSurvivors(carriers, unit.wargear ?? [], unit.lines) : undefined
}
