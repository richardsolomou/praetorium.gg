import { withArticle } from '../../../text'
import { type Dispatch, type SetStateAction, useCallback, useMemo, useRef, useState } from 'react'
import { withoutUnit } from '../../../../core/attachedUnits'
import { countBy, remember } from '../../../../core/collections'
import type { RosterPick, VsPick } from '../../../../core/roster'
import type { CustomUnit } from '../../../../core/customUnits'
import { withHeldVs, withoutTranslation } from '../../../../core/savedPicks'
import { type UnavailableSelection, withoutUnavailableSelections } from '../../../../core/rosterSelections'
import {
  isUnitCompositionChoice,
  VS_ALLEGIANCE,
  VS_ENHANCEMENT,
  VS_MODELS,
  VS_UPGRADE,
  vsModelKinds,
  vsWithSpread,
} from '../../../../core/unitChoices'
import type { VsDataDefinitions } from '../../../../core/vsDataConstruction'
import { type VsProblem, type VsRosterUnit, vsUnderMinimum, vsWargearPoints } from '../../../../core/vsDataRoster'
import {
  vsRecomposed,
  vsRegrouped,
  vsResized,
  vsUnitDefinitions,
  vsUnitProblems,
  vsUnitSize,
  type VsUnitRecords,
} from '../../../../core/vsDataUnit'
import { type KeyedPick, positionedAnnotatedPicks, positionedPicks } from '../rosterPicks'
import { pressedCounts, type SpreadUpdate } from './loadoutModel'
import { pricedAs } from './pricePlaceholder'
import { type RemovedUnit, withRemovedUnit } from './removedUnit'

/**
 * A group told to hold nothing holds nothing, however it came to be filled.
 *
 * The same group can be answered as one chosen option or as a spread of counts, and
 * only one of those is a choice. Clearing the choice alone would leave the count
 * behind, which puts the option straight back. Anything recorded under the group's
 * own options goes too: those describe a loadout that is no longer carried.
 */
function emptied(spreads: Record<string, Record<string, number>> | undefined, key: string) {
  if (!spreads) return spreads
  const entries = Object.entries(spreads).filter(([stored]) => stored !== key && !stored.startsWith(`${key}/`))
  return entries.length === Object.keys(spreads).length ? spreads : Object.fromEntries(entries)
}

/**
 * A group saved as one chosen option or as counts, never both: spreads apply after
 * choices, so a stale spread would overrule the option just chosen.
 */
function without<T>(entries: Record<string, T> | undefined, key: string) {
  if (!entries || !Object.hasOwn(entries, key)) return entries
  const { [key]: _removed, ...rest } = entries
  return rest
}

function withoutEmbark<T extends RosterPick>(pick: T): T {
  if (pick.embarkedIn === undefined) return pick
  const { embarkedIn: _embarkedIn, ...rest } = pick
  return rest as T
}

/** A character embarks with the unit it joins, so its own starting embark goes. */
const joining = <T extends RosterPick>(pick: T, host: number): T => ({ ...withoutEmbark(pick), attachedTo: host })

/** Only what an edit needs to read back off the priced list. */
type SizedUnit = {
  size: { models: number; min: number; max: number; options?: number[] }
  toggles: { key: string; name: string }[]
  choices: {
    key: string
    name?: string
    optional?: boolean
    room?: number
    bundlesModels?: true
    bundleBySize?: Record<number, string>
    options: { id: string; name?: string; count: number; min?: number; default?: boolean }[]
  }[]
  models?: { members: { choiceKey: string | null }[] }[]
  /** A VS Data pick's own records, which its edits are made against. */
  vs?: VsUnitRecords
}

const vsDefinitions = new WeakMap<VsUnitRecords, VsDataDefinitions>()

/**
 * A VS Data pick after one edit, made against its unit's records: what VS Data's checker finds wrong with the unit may
 * not grow, so a press its caps or groups do not allow changes nothing.
 */
function vsEdited<T extends RosterPick>(
  pick: T,
  records: VsUnitRecords | undefined,
  edit: (definitions: VsDataDefinitions, unit: VsRosterUnit, vs: VsPick, army: string | undefined) => VsRosterUnit | null,
  /** Problems the edit may add, as a swap may leave options under their minimum for the player to fill next. */
  allowed: (problem: VsProblem) => boolean = () => false,
): T {
  if (!pick.vs || !records) return pick
  const definitions = remember(vsDefinitions, records, () => vsUnitDefinitions(records))
  const unit: VsRosterUnit = { unit: records.unit.id, models: pick.vs.models, options: pick.vs.options }
  // The army the list is in opens or closes the unit's army-gated options, as the price that sent the records read it.
  const { army } = records
  const next = edit(definitions, unit, pick.vs, army)
  const counted = (picked: VsRosterUnit) => vsUnitProblems(definitions, picked, army).filter((problem) => !allowed(problem)).length
  if (!next || counted(next) > counted(unit)) return pick
  const options = next.options ?? {}
  // A translated pick's own catalogue choices stand for its VS Data choices only while those are unchanged; they arm nothing.
  const { choices: _choices, spreads: _spreads, ...rest } = pick
  const kept = takenOf(options) === takenOf(pick.vs.options) ? pick : (rest as T)
  // The player arming the unit themselves settles a carrier a translation guessed.
  const { carrierGuessed: _guessed, ...vs } = pick.vs
  return { ...kept, vs: { ...vs, models: next.models ?? pick.vs.models, options } }
}

/**
 * A VS Data pick with one of its option groups answered, as a press makes it: unchanged where VS Data's checker refuses it.
 * An answer may leave options under their minimum, as a Daemonic Charioteer leaving Daemon of Plague, which counts as its
 * melee weapon, for a patron whose weapons it has yet to take: the player arms it next, as they arm a new pick. Refused,
 * the patron could never change back.
 */
function vsChosen<T extends RosterPick>(
  pick: T,
  unit: Pick<SizedUnit, 'choices' | 'vs'> | undefined,
  key: string,
  optionId: string,
  allowed: (problem: VsProblem) => boolean = vsUnderMinimum,
): T {
  const ids = unit?.choices.find((choice) => choice.key === key)?.options.map((option) => option.id) ?? []
  return vsEdited(
    pick,
    unit?.vs,
    (definitions, picked, held, army) => {
      const current = Object.fromEntries(ids.map((id) => [id, held.options[key]?.[id] ?? 0]))
      const counts = Object.fromEntries(ids.map((id) => [id, id === optionId ? 1 : 0]))
      return vsWithSpread(definitions, picked, key, current, counts, army)
    },
    allowed,
  )
}

/** A VS Data pick with one group's counts changed by `update`, as a press makes it: unchanged where VS Data's checker refuses it. */
function vsSpread<T extends RosterPick>(
  pick: T,
  unit: Pick<SizedUnit, 'choices' | 'vs'> | undefined,
  key: string,
  update: SpreadUpdate,
  allowed?: (problem: VsProblem) => boolean,
): T {
  const ids = unit?.choices.find((choice) => choice.key === key)?.options.map((option) => option.id) ?? []
  return vsEdited(
    pick,
    unit?.vs,
    (definitions, picked, vs, army) => {
      const held = key === VS_MODELS ? vs.models : (vs.options[key] ?? {})
      const current = Object.fromEntries(ids.map((id) => [id, held[id] ?? 0]))
      const counts = update(current)
      if (!counts) return null
      if (key !== VS_MODELS) return vsWithSpread(definitions, picked, key, current, counts, army)
      const regrouped = { ...picked, models: { ...vs.models, ...counts } }
      // A model given up takes its options with it, so the unit is refitted at the size it keeps. Counts none of its
      // compositions field go to the nearest one the press leads towards; where there is none the press is refused, even
      // where the refit cures another problem beside it, as wargear past its cap.
      const next = vsRegrouped(definitions, regrouped, vsUnitSize(definitions, picked), army)
      return vsUnitProblems(definitions, next, army).some((problem) => problem.code === 'unit-composition')
        ? vsRecomposed(definitions, picked, counts, army)
        : next
    },
    allowed,
  )
}

/** Whether a VS Data pick takes changes to its groups' counts, each pressed in turn as `spread` presses it. */
export function vsTakesSpread(
  pick: RosterPick,
  unit: Pick<SizedUnit, 'choices' | 'vs'> | undefined,
  updates: readonly (readonly [string, SpreadUpdate])[],
): boolean {
  if (!unit?.vs) return true
  let current: RosterPick = withHeldVs(pick)
  if (!current.vs) return true
  for (const [key, update] of updates) {
    const next = vsSpread(current, unit, key, update)
    if (next === current) return false
    current = next
  }
  return true
}

/**
 * Whether a VS Data pick takes every step of a swap, each pressed as `choose` presses it: a step its checker refuses would
 * leave the swap half made, as a Captain putting down a pistol for a Relic Shield whose other cap is still full.
 */
export function vsTakesSteps(
  pick: RosterPick,
  unit: Pick<SizedUnit, 'choices' | 'vs'> | undefined,
  steps: readonly (readonly [string, string])[],
): boolean {
  if (!unit?.vs) return true
  // A pick still read from the translation it was served is pressed as that translation, as `editedPick` presses it.
  let current: RosterPick = withHeldVs(pick)
  if (!current.vs) return true
  for (const [key, optionId] of steps) {
    const next = vsChosen(current, unit, key, optionId)
    if (next === current) return false
    current = next
  }
  return true
}

/** One press on a unit's wargear: a group's answer, as `choose` presses it, or a change to its counts, as `spread` does. */
export type WargearPress = readonly [key: string, press: string | SpreadUpdate]

/**
 * What presses made in turn change a VS Data pick's price by, against what it holds now or, with `after`, once those
 * presses are made. A press its checker refuses is priced all the same, for an option shown but not offered. Undefined
 * where a press changes no counts, or the unit's records can't price it.
 */
export function vsPriceChange(
  pick: RosterPick,
  unit: Pick<SizedUnit, 'choices' | 'vs'> | undefined,
  presses: readonly WargearPress[],
  after: readonly WargearPress[] = [],
): number | undefined {
  const records = unit?.vs
  const held: RosterPick = withHeldVs(pick)
  if (!records?.points || !held.vs) return undefined
  if (!records.points.length) return 0
  const definitions = remember(vsDefinitions, records, () => vsUnitDefinitions(records))
  const pressed = (from: RosterPick | undefined, made: readonly WargearPress[]) => {
    let current = from
    for (const [key, press] of made) {
      if (!current) return undefined
      const any = () => true
      const next: RosterPick =
        typeof press === 'string' ? vsChosen(current, unit, key, press, any) : vsSpread(current, unit, key, press, any)
      current = next === current ? undefined : next
    }
    return current
  }
  const from = pressed(held, after)
  const to = pressed(from, presses)
  if (!from?.vs || !to?.vs) return undefined
  const points = ({ models, options }: VsPick) => vsWargearPoints(definitions, { unit: records.unit.id, models, options })
  return points(to.vs) - points(from.vs)
}

const takenOf = (options: VsPick['options']) =>
  Object.entries(options)
    .flatMap(([option, choices]) => Object.entries(choices).flatMap(([choice, n]) => (n > 0 ? [`${option}/${choice}=${n}`] : [])))
    .toSorted()
    .join()

/** A VS Data unit's next listed size from `models`, in the direction it moved, as its sizes are often far apart. */
function vsSize(sizes: readonly number[], current: number, wanted: number) {
  const sorted = sizes.toSorted((one, other) => one - other)
  if (wanted > current) return sorted.find((size) => size >= wanted) ?? sorted.at(-1)!
  if (wanted < current) return sorted.findLast((size) => size <= wanted) ?? sorted[0]!
  return current
}

/**
 * Whether a pick's edits write its `vs`: a VS pick its unit's VS Data records price. A VS pick of a datasheet VS Data does
 * not define in the list's rules version is built from the catalogue, and edited as the catalogue builds it.
 */
const editsVs = (pick: RosterPick, unit: Pick<SizedUnit, 'vs'> | undefined): pick is RosterPick & { vs: VsPick } =>
  Boolean(pick.vs && unit?.vs)

/** How many models a pick fields as drafted: a VS pick by its `vs`, as its edits leave the catalogue `models` behind. */
export function draftModels(pick: RosterPick, unit: Pick<SizedUnit, 'vs'> | undefined): number | undefined {
  const records = unit?.vs
  if (!pick.vs || !records) return pick.models
  const definitions = remember(vsDefinitions, records, () => vsUnitDefinitions(records))
  return vsUnitSize(definitions, { unit: records.unit.id, models: pick.vs.models, options: pick.vs.options })
}

/** A VS pick's kinds of model as drafted, each with the wargear its options leave it, as its price will draw them. */
export function draftModelKinds(pick: RosterPick, unit: Pick<SizedUnit, 'vs'> | undefined) {
  const records = unit?.vs
  if (!pick.vs || !records) return undefined
  const definitions = remember(vsDefinitions, records, () => vsUnitDefinitions(records))
  return vsModelKinds(definitions, { unit: records.unit.id, models: pick.vs.models, options: pick.vs.options }, records.army)
}

/**
 * A pick after one edit. One still read from a translation it was served is edited as that translation where its unit
 * is priced by VS Data, else as its catalogue choices, and the edit saves the result as the pick's own; a pick the edit
 * leaves alone keeps reading its translation.
 */
function editedPick<T extends RosterPick>(pick: T, unit: Pick<SizedUnit, 'vs'> | undefined, edit: (pick: T) => T): T {
  if (!pick.translatedVs || pick.vs) return edit(pick)
  const held = (unit?.vs ? withHeldVs(pick) : withoutTranslation(pick)) as T
  const next = edit(held)
  return next === held ? pick : next
}

/**
 * A pick after the player edits its loadout. One whose `vs` its unit's VS Data here can't read (`vsPickIn`), as a device
 * holding a download older than the VS Data the pick was saved in, is built and edited as its catalogue choices, so the
 * edit saves without that `vs`: kept beside the edited choices, it is what VS Data that does read it builds, and the edit
 * would be lost there. Without it the pick reads as its catalogue choices everywhere, as one saved before VS Data does.
 */
function editedLoadout<T extends RosterPick>(pick: T, unit: Pick<SizedUnit, 'vs'> | undefined, edit: (pick: T) => T): T {
  if (!unit || unit.vs || !(pick.vs || pick.translatedVs)) return editedPick(pick, unit, edit)
  const { vs: _unread, ...rest } = withoutTranslation(pick)
  const held = rest as T
  const next = edit(held)
  return next === held ? pick : next
}

/** A pick holding its Warlord toggle, keyed `key`, or giving it up; a VS pick names the model the toggle is keyed by. */
export function withWarlord<T extends RosterPick>(pick: T, unit: Pick<SizedUnit, 'vs'> | undefined, key: string, held: boolean): T {
  return editedPick(pick, unit, (own) => {
    if (!editsVs(own, unit)) return { ...own, toggles: { ...own.toggles, [key]: held ? 1 : 0 } }
    const { warlord: _previous, ...rest } = own.vs
    return { ...own, vs: held ? { ...rest, warlord: key } : rest }
  })
}

/** A VS Data pick's one Enhancement or upgrade, set from either choice; clearing one choice leaves the other's. */
function withEnhancement(vs: VsPick, offered: readonly string[], chosen: string): VsPick {
  if (!chosen && (!vs.enhancement || !offered.includes(vs.enhancement))) return vs
  const { enhancement: _previous, ...rest } = vs
  return chosen ? { ...rest, enhancement: chosen } : rest
}

/**
 * Saved model counts moved with the squad's size, so they still describe every body.
 *
 * Counts start from what the unit was built with, which is what the player saw. A
 * squad grows into its default loadout and shrinks out of it first, then out of the
 * largest remaining loadout and finally out of specialists filed under it. Groups the
 * pick never saved are left to the build.
 */
function resizedSpreads(unit: SizedUnit, saved: Record<string, Record<string, number>>, change: number) {
  const bodies = unit.choices.filter((choice) =>
    unit.models?.some((model) => model.members.some((member) => member.choiceKey === choice.key)),
  )
  const squad = bodies.find((choice) => !choice.optional && saved[choice.key])
  if (!squad || !change) return saved
  const counts = (choice: SizedUnit['choices'][number]) => Object.fromEntries(choice.options.map((option) => [option.id, option.count]))
  const next = { ...saved, [squad.key]: counts(squad) }
  const ordered = (choice: SizedUnit['choices'][number]) =>
    choice.options
      .map((option) => ({ ...option, count: next[choice.key]?.[option.id] ?? option.count }))
      .toSorted((one, other) => Number(Boolean(other.default)) - Number(Boolean(one.default)) || other.count - one.count)
  if (change > 0) {
    const receiver = ordered(squad)[0]
    if (receiver) next[squad.key] = { ...next[squad.key], [receiver.id]: receiver.count + change }
    return next
  }
  let removing = -change
  for (const group of [squad, ...bodies.filter((choice) => choice.optional && choice.key.startsWith(`${squad.key}/`))]) {
    for (const option of ordered(group)) {
      const taken = Math.min(removing, Math.max(0, option.count - (option.min ?? 0)))
      if (!taken) continue
      next[group.key] = { ...(next[group.key] ?? counts(group)), [option.id]: option.count - taken }
      removing -= taken
    }
  }
  return next
}

export function canAddCopy(entryId: string, held: number, limits: ReadonlyMap<string, number | null>) {
  const limit = limits.get(entryId)
  return limit !== undefined && (limit === null || held < limit)
}

type Held = Readonly<Record<string, number>>

/** The entry ID the picker lists a unit by, for each other ID of the same unit, as the price names it with the unit limits. */
export type ListedAs = ReadonlyMap<string, string>
const ONE_ID_EACH: ListedAs = new Map()

/** How many copies `picks` hold of a datasheet's unit, by whichever of its entry IDs. */
const copiesOf = (entryId: string, picks: readonly { entryId: string }[], listedAs: ListedAs = ONE_ID_EACH) => {
  const listed = (id: string) => listedAs.get(id) ?? id
  return picks.filter((pick) => listed(pick.entryId) === listed(entryId)).length
}

/** How many of each datasheet's unit the list holds, under every entry ID of the unit. */
export function heldCopies(picks: readonly { entryId: string }[], listedAs: ListedAs): Held {
  const counts = countBy(picks, (pick) => listedAs.get(pick.entryId) ?? pick.entryId)
  const others = [...listedAs].flatMap(([entryId, listed]) => (counts.has(listed) ? [[entryId, counts.get(listed)!] as const] : []))
  return Object.fromEntries([...counts, ...others])
}

/** Copies of `batch[at]`'s unit once `before` and the picks ahead of it in `batch` are added to those `held`. */
export const heldWith = (
  held: Held,
  batch: readonly { entryId: string }[],
  at: number,
  before: readonly { entryId: string }[] = [],
  listedAs?: ListedAs,
) => (held[batch[at]!.entryId] ?? 0) + copiesOf(batch[at]!.entryId, [...before, ...batch.slice(0, at)], listedAs)

/** Whether every pick in `batch` fits the unit limits, each counted after the ones ahead of it. */
export const batchFits = (
  batch: readonly { entryId: string }[],
  held: Held,
  limits: ReadonlyMap<string, number | null>,
  before: readonly { entryId: string }[] = [],
  listedAs?: ListedAs,
) => batch.every((pick, at) => canAddCopy(pick.entryId, heldWith(held, batch, at, before, listedAs), limits))

/** What each capped datasheet's limit grows with, such as "Khorne Battleline". */
export type LimitUnlocks = ReadonlyMap<string, string>

const NOT_OFFERED = 'This roster’s army does not include that unit.'

export function unitLimitMessage(
  entryId: string,
  held: number,
  limits: ReadonlyMap<string, number | null>,
  unlocks: LimitUnlocks = new Map(),
) {
  const limit = limits.get(entryId)
  // Known limits that leave a unit out mean the list may not take it, as a saved unit its army no longer offers.
  if (limit === undefined) return limits.size ? NOT_OFFERED : 'Checking unit limits…'
  if (limit === null || held < limit) return null
  const unlockedBy = unlocks.get(entryId)
  if (limit === 0)
    return unlockedBy
      ? `Add ${withArticle(unlockedBy)} unit to the roster first.`
      : 'No copies available with the current detachments and prerequisite units.'
  const reached = `Limit reached: ${held} of ${limit} permitted copies in the roster.`
  return unlockedBy ? `${reached} More ${unlockedBy} units allow more.` : reached
}

/** What one more of a datasheet costs a roster that already holds `held` of it. */
export const nextCopyPoints = (unit: { points: number | null; laterCopyPoints?: readonly number[] }, held: number) =>
  (held > 0 && unit.laterCopyPoints ? unit.laterCopyPoints[Math.min(held, unit.laterCopyPoints.length) - 1] : undefined) ?? unit.points

/** The roster unit a newly added unit joins, or the one that joins it. */
export type AttachLink = { joins: number } | { joinedBy: number }

type RequestedUnit = { kind: 'pending' } | { kind: 'add' } | { kind: 'refused'; reason: 'limit' | 'not_offered'; message: string }

/** A unit asked for from outside the builder waits for the roster's own limits, then gets the picker's answer. */
export function requestedUnit(
  entryId: string,
  held: number,
  limits: ReadonlyMap<string, number | null> | null,
  unlocks?: LimitUnlocks,
): RequestedUnit {
  if (!limits) return { kind: 'pending' }
  if (canAddCopy(entryId, held, limits)) return { kind: 'add' }
  const message = limits.has(entryId) ? unitLimitMessage(entryId, held, limits, unlocks) : null
  return message ? { kind: 'refused', reason: 'limit', message } : { kind: 'refused', reason: 'not_offered', message: NOT_OFFERED }
}

/**
 * The list being edited, in the two shapes the builder reads it in.
 *
 * Picks carry their own key: the same datasheet may legitimately appear twice, so a
 * key is the only thing that tells two of them apart while they are being moved
 * around. Everything the picks are sent to counts positions instead, which is what
 * `positioned` is for — the price and the datasheet — and `annotated` adds the
 * nicknames and notes a saved row keeps.
 */
export function usePicks(initial: readonly RosterPick[]) {
  const [picks, setPicks] = useState<KeyedPick[]>(() => initial.map((pick, key) => ({ ...pick, key })))
  const nextKey = useRef(initial.length)
  const allocateKey = useCallback(() => nextKey.current++, [])
  // A list taken in whole numbers its units afresh, so a key may then name another unit; this counts each time it happens.
  const [takenIn, setTakenIn] = useState(0)
  const resetPicks = useCallback((saved: readonly RosterPick[]) => {
    nextKey.current = saved.length
    setPicks(saved.map((pick, key) => ({ ...pick, key })))
    setTakenIn((count) => count + 1)
  }, [])
  const positioned = useMemo(() => positionedPicks(picks), [picks])
  const annotated = useMemo(() => positionedAnnotatedPicks(picks), [picks])

  return { picks, setPicks, resetPicks, positioned, annotated, allocateKey, takenIn }
}

/**
 * The pick that should be the army's one Warlord, when the list says otherwise.
 *
 * A unit the data requires as Warlord takes it from everyone else. Otherwise two crowns
 * keep the one added first, and with `fill` an empty list crowns the eligible unit added
 * first, which the ever-increasing keys record. `fill` is only set when units arrive or
 * leave, so a Warlord the player takes away deliberately stays away.
 */
export function settledWarlord(
  picks: readonly KeyedPick[],
  units: readonly ({ toggles: readonly { key: string; name: string; selected?: boolean; required?: boolean }[] } | undefined)[],
  fill: boolean,
) {
  const warlords = units.flatMap((unit, index) => {
    const toggle = unit?.toggles.find((candidate) => candidate.name === 'Warlord')
    const key = picks[index]?.key
    return toggle && key !== undefined ? [{ index, key, toggle }] : []
  })
  const first = (eligible: typeof warlords) =>
    eligible.reduce<(typeof warlords)[number] | undefined>(
      (earliest, entry) => (earliest && earliest.key < entry.key ? earliest : entry),
      undefined,
    )
  const selected = warlords.filter((entry) => entry.toggle.selected)
  const chosen = first(warlords.filter((entry) => entry.toggle.required)) ?? first(selected) ?? (fill ? first(warlords) : undefined)
  if (!chosen || (selected.length === 1 && selected[0]!.index === chosen.index)) return null
  return { index: chosen.index, toggle: chosen.toggle.key }
}

/**
 * Every edit a player can make to the list.
 *
 * A plain factory rather than a hook, so it can be handed the priced list — which is
 * the server's answer to these very picks, and therefore only known after they are.
 */
export function pickEditor(
  setPicks: Dispatch<SetStateAction<KeyedPick[]>>,
  context: {
    catalogueId: string
    units: readonly (SizedUnit | undefined)[]
    limits?: ReadonlyMap<string, number | null>
    listedAs?: ListedAs
    /** What a datasheet the builder fields by VS Data starts as when added. */
    firstPicks?: ReadonlyMap<string, VsPick>
    /**
     * `units` are an earlier price's, kept while the picks reprice, given as the pick each was priced from by place
     * (`pricedPicksOf`) where that is known: one built from the catalogue may stand for a pick that has since taken a `vs`
     * VS Data reads, as a reselect writes, so a loadout edit keeps the `vs` of a pick its unit wasn't priced from as it
     * stands, and of every pick where `true` says no more.
     */
    repricing?: boolean | readonly (RosterPick | undefined)[]
  },
  allocateKey: () => number,
) {
  const { repricing } = context
  /** A loadout edit drops an unread `vs` only where the pick's unit was priced from the pick as it stands. */
  const loadoutEdit =
    (at: number) =>
    <T extends RosterPick>(pick: T, unit: Pick<SizedUnit, 'vs'> | undefined, edit: (pick: T) => T): T =>
      (!repricing || (repricing !== true && pricedAs(repricing[at], pick)) ? editedLoadout : editedPick)(pick, unit, edit)
  const editAt = (index: number, edit: (pick: KeyedPick) => KeyedPick, edited = editedPick) =>
    setPicks((current) => current.map((pick, at) => (at === index ? edited(pick, context.units[at], edit) : pick)))
  const editLoadoutAt = (index: number, edit: (pick: KeyedPick) => KeyedPick) => editAt(index, edit, loadoutEdit(index))

  /** Keys only move forward, so history cannot mistake a replacement for a deleted unit. */
  const insert = (choose: (picks: readonly KeyedPick[]) => { pick: RosterPick; after?: number } | null) => {
    const key = allocateKey()
    setPicks((current) => {
      const chosen = choose(current)
      if (!chosen) return current
      const keyed = { ...chosen.pick, key }
      const { after } = chosen
      return after === undefined ? [...current, keyed] : [...current.slice(0, after + 1), keyed, ...current.slice(after + 1)]
    })
  }

  return {
    /** A linked unit is added already joined to, or joined by, the unit it was chosen for. */
    add: (entryId: string, link?: AttachLink) => {
      const key = allocateKey()
      setPicks((current) => {
        if (!context.limits || !canAddCopy(entryId, copiesOf(entryId, current, context.listedAs), context.limits)) return current
        const partner = link && ('joins' in link ? link.joins : link.joinedBy)
        if (partner !== undefined && !current.some((pick) => pick.key === partner)) return current
        const first = context.firstPicks?.get(entryId)
        const added: KeyedPick = {
          entryId,
          catalogueId: context.catalogueId,
          key,
          ...(first ? { vs: first } : {}),
          ...(link && 'joins' in link ? { attachedTo: link.joins } : {}),
        }
        const rest = link && 'joinedBy' in link ? current.map((pick) => (pick.key === link.joinedBy ? joining(pick, key) : pick)) : current
        return [...rest, added]
      })
    },

    /**
     * A saved loadout joins as units of its own, priced and checked like any other, its attached
     * units already joined. It is added whole or not at all.
     */
    apply: (loadout: readonly RosterPick[]) => {
      const keys = loadout.map(() => allocateKey())
      setPicks((current) => {
        const { limits } = context
        if (!limits) return current
        const added = loadout.map((pick, at) => ({
          ...withHeldVs(pick),
          key: keys[at] as number,
          attachedTo: at === 0 || pick.attachedTo === undefined ? undefined : keys[pick.attachedTo],
        }))
        return batchFits(added, {}, limits, current, context.listedAs) ? [...current, ...added] : current
      })
    },

    /** A copy takes the loadout and customisation; the nickname, note and seat in a transport belong to the unit it was copied from. */
    duplicate: (index: number) =>
      insert((current) => {
        const pick = current[index]
        if (!pick || !context.limits || !canAddCopy(pick.entryId, copiesOf(pick.entryId, current, context.listedAs), context.limits))
          return null
        const { nickname: _nickname, note: _note, embarkedIn: _embarkedIn, ...copy } = withHeldVs(pick)
        return { pick: copy, after: index }
      }),

    /** Everything standing with the dropped unit is left standing alone, never pointing at a gap. */
    drop: (index: number) =>
      setPicks((current) => {
        const going = current[index]?.key
        if (going === undefined) return current
        return withoutUnit(current, going).map((standing) => (standing.embarkedIn === going ? withoutEmbark(standing) : standing))
      }),

    /**
     * Puts a removed unit back. One that was the Warlord takes the crown back from the unit the list gave it to when it left.
     */
    restore: (removed: RemovedUnit, warlord: boolean) =>
      setPicks((current) => {
        if (current.length >= 100) return current
        const standing = warlord
          ? current.map((held, at) => {
              const unit = context.units[at]
              const key = held.vs?.warlord ?? unit?.toggles.find((toggle) => toggle.name === 'Warlord')?.key
              return key === undefined ? held : withWarlord(held, unit, key, false)
            })
          : current
        return withRemovedUnit(standing, removed)
      }),

    resize: (index: number, step: (models: number) => number) =>
      editLoadoutAt(index, (pick) => {
        const unit = context.units[index]
        if (editsVs(pick, unit))
          return vsEdited(pick, unit?.vs, (definitions, picked, _vs, army) => {
            const current = vsUnitSize(definitions, picked)
            const sizes = definitions.get('unit', picked.unit)!.data.sizes
            return vsResized(definitions, picked, vsSize(sizes, current, step(current)), army)
          })
        const models = step(pick.models ?? unit?.size.models ?? 0)
        const compositions = unit?.size.options?.length
          ? unit.choices.filter(
              (choice) => choice.bundlesModels || isUnitCompositionChoice({ name: choice.name ?? '', options: choice.options }),
            )
          : []
        const inside = (key: string) => compositions.some((choice) => key === choice.key || key.startsWith(`${choice.key}/`))
        const equipment = unit?.choices.filter((choice) => inside(choice.key) && !compositions.includes(choice)) ?? []
        const sized = unit ? Math.min(Math.max(models, unit.size.min), unit.size.max) : models
        return {
          ...pick,
          models: sized,
          ...(unit && pick.spreads && !compositions.length
            ? { spreads: resizedSpreads(unit, pick.spreads, sized - unit.size.models) }
            : {}),
          ...(compositions.length
            ? {
                choices: Object.fromEntries([
                  ...Object.entries(pick.choices ?? {}).filter(([key]) => !inside(key)),
                  ...compositions.flatMap((choice) => {
                    const bundle = choice.bundleBySize?.[sized]
                    return bundle ? [[choice.key, bundle] as const] : []
                  }),
                ]),
                spreads: Object.fromEntries([
                  ...Object.entries(pick.spreads ?? {}).filter(([key]) => !inside(key)),
                  ...equipment.map((choice) => [
                    choice.key,
                    pick.spreads?.[choice.key] ?? Object.fromEntries(choice.options.map((option) => [option.id, option.count])),
                  ]),
                ]),
              }
            : {}),
        }
      }),

    choose: (index: number, key: string, optionId: string) =>
      editLoadoutAt(index, (pick) => {
        if (editsVs(pick, context.units[index])) {
          const vs = pick.vs
          if (key === VS_ENHANCEMENT || key === VS_UPGRADE) {
            const offered = context.units[index]?.choices.find((choice) => choice.key === key)?.options.map((option) => option.id) ?? []
            return { ...pick, vs: withEnhancement(vs, offered, optionId) }
          }
          if (key === VS_ALLEGIANCE) {
            const { allegiance: _previous, ...rest } = vs
            return { ...pick, vs: optionId ? { ...rest, allegiance: optionId } : rest }
          }
          return vsChosen(pick, context.units[index], key, optionId)
        }
        const choices = { ...pick.choices }
        if (optionId) choices[key] = optionId
        else delete choices[key]
        const { models, ...rest } = pick
        // A bundle states its own size, so a count saved beside it would disagree.
        const sizing = context.units[index]?.choices.some((choice) => choice.key === key && choice.bundlesModels)
        return {
          ...(sizing ? rest : { ...rest, ...(models === undefined ? {} : { models }) }),
          choices,
          spreads: optionId ? without(pick.spreads, key) : emptied(pick.spreads, key),
        }
      }),

    /** How many of each option a group holds, leaving the unit's other groups alone. */
    spread: (index: number, key: string, update: SpreadUpdate) =>
      editLoadoutAt(index, (pick) => {
        const unit = context.units[index]
        if (editsVs(pick, unit)) return vsSpread(pick, unit, key, update)
        const current = pressedCounts(unit?.choices.find((choice) => choice.key === key) ?? { options: [] }, pick.spreads?.[key])
        const counts = update(current)
        if (!counts) return pick
        return {
          ...pick,
          models: pick.models ?? unit?.size.models,
          choices: without(pick.choices, key),
          spreads: { ...pick.spreads, [key]: { ...current, ...counts } },
        }
      }),

    /**
     * A toggle on one unit. The warlord is the army's one warlord, so claiming it
     * gives up every other claim rather than leaving two on the list.
     */
    toggle: (index: number, key: string, name: string, enabled: boolean) =>
      setPicks((current) =>
        current.map((held, at) => {
          const unit = context.units[at]
          return (at === index ? loadoutEdit(at) : editedPick)(held, unit, (pick) => {
            if (editsVs(pick, unit)) {
              if (at === index) return withWarlord(pick, unit, key, enabled)
              return name === 'Warlord' && enabled && pick.vs.warlord ? withWarlord(pick, unit, pick.vs.warlord, false) : pick
            }
            const toggles = { ...pick.toggles }
            if (name === 'Warlord' && enabled) {
              for (const candidate of context.units[at]?.toggles ?? []) if (candidate.name === name) toggles[candidate.key] = 0
            }
            return at === index ? { ...pick, toggles: { ...toggles, [key]: enabled ? 1 : 0 } } : { ...pick, toggles }
          })
        }),
      ),

    join: (index: number, targetKey: number | undefined) =>
      editAt(index, (pick) => (targetKey === undefined ? { ...pick, attachedTo: undefined } : joining(pick, targetKey))),

    /** Where the unit with this key starts: in the transport with that key, or on the battlefield. */
    embark: (key: number, transportKey: number | undefined) =>
      setPicks((current) =>
        current.map((pick) =>
          pick.key !== key ? pick : transportKey === undefined ? withoutEmbark(pick) : { ...pick, embarkedIn: transportKey },
        ),
      ),

    /** Starting embarks the list can no longer hold, put back on the battlefield together. */
    disembark: (keys: readonly number[]) =>
      setPicks((current) => current.map((pick) => (keys.includes(pick.key) ? withoutEmbark(pick) : pick))),

    /** An emptied field is removed rather than saved blank. */
    annotate: (index: number, field: 'nickname' | 'note', value: string) =>
      editAt(index, (pick) => {
        const { [field]: _previous, ...rest } = pick
        return value.trim() ? { ...rest, [field]: value } : rest
      }),

    /**
     * The player's own changes to a unit for narrative play. `undefined`, or a customisation with nothing left changed,
     * puts it back as its datasheet prints it, so customise mode turned on and left untouched leaves no trace.
     */
    customise: (index: number, custom: CustomUnit | undefined) =>
      editAt(index, (pick) => {
        const { custom: previous, ...rest } = pick
        const { weaponRows: _read, ...changes } = custom ?? {}
        if (!custom || !Object.keys(changes).length) return rest
        // A new one lacks nothing the list stores. One already there may have come through an older app, so it keeps what it says.
        return { ...rest, custom: previous ? custom : { ...custom, weaponRows: true } }
      }),

    /** The player confirming the model a translation put an item on. */
    keepCarrier: (index: number) =>
      editAt(index, (pick) => {
        if (!pick.vs?.carrierGuessed) return pick
        const { carrierGuessed: _kept, ...vs } = pick.vs
        return { ...pick, vs }
      }),

    /** Selections pricing reported unavailable, which the editor offers no option to clear. */
    resetUnavailable: (unavailable: readonly UnavailableSelection[]) =>
      setPicks((current) => current.map((pick, at) => withoutUnavailableSelections(pick, at, unavailable))),

    /** Whether a unit kept as it was last built (`servedFrozenPick`) can be fielded afresh by VS Data. */
    canReselect: (entryId: string) => Boolean(context.firstPicks?.has(entryId)),

    /**
     * A unit kept as it was last built, fielded afresh as the picker adds it by VS Data, for the player to choose its options
     * again. It keeps its place, name, note, customisation, the unit it joins and its transport; its saved choices and frozen
     * record go.
     */
    reselect: (index: number) =>
      setPicks((current) =>
        current.map((pick, at) => {
          const first = context.firstPicks?.get(pick.entryId)
          if (at !== index || !first) return pick
          const { key, entryId, catalogueId, attachedTo, embarkedIn, nickname, note, custom } = pick
          return {
            key,
            entryId,
            ...(catalogueId === undefined ? {} : { catalogueId }),
            ...(attachedTo === undefined ? {} : { attachedTo }),
            ...(embarkedIn === undefined ? {} : { embarkedIn }),
            ...(nickname === undefined ? {} : { nickname }),
            ...(note === undefined ? {} : { note }),
            ...(custom === undefined ? {} : { custom }),
            vs: first,
          }
        }),
      ),
  }
}
