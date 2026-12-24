import { escapeRegExp } from '../../../../core/text'
import { groupBy, uniqueBy } from '../../../../core/collections'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { ModelLine } from '../../../../core/battle'
import type { CombatFacts } from '../../../../core/combatReading'
import type { VsPick } from '../../../../core/roster'
import { VS_MODELS } from '../../../../core/unitChoices'
import { upgradedFrom } from '../../../../core/upgradedWeapon'
import type { ReminderSuggestion } from '../../../../core/reminders'
import type { VsDataUnit } from '../../../../shared/vsData'
import { weaponProfileGroups } from '../../../datasheet'
import {
  modelFixedCount,
  modelRowCount,
  modelRowPieceCount,
  modelRowPieces,
  modelRowSources,
  type ModelKind,
  type ModelRow,
  type ModelRowSource,
} from '../../../../core/unitShape'
import { sameWargear, wargearBaseName, wargearKey } from '../../../../core/wargearNames'
import { bsdataSpellings } from '../../../../shared/wargearSpellings'

/**
 * What the loadout pane is drawing, and the reasoning that does not need a screen.
 *
 * Matching a wargear name to the profiles and rules that describe it, ordering the
 * rows of a card, and working out what a step on one option does to its siblings. All
 * of it pure, so the pane's own file is only the drawing.
 */

export type LoadoutChoice = {
  key: string
  name: string
  chosen: string
  optional: boolean
  carried: boolean
  room: number
  least?: number
  multiplePerModel?: true
  ownSlot?: true
  /** Its option replaces nothing, as VS Data's "wargear" options do: what it gives comes on top of what the model holds. */
  addsOnly?: true
  /** The other choices each model may answer only one of with this one, as a Tempestus Scion's swap and its add-ons. */
  oneWith?: string[]
  /** What the unit must take before this choice is offered, in its reference words: "Only for a unit that takes Flamer." */
  prerequisites?: string[]
  /** The place on the model, or the role in the squad, every option of the choice fills, as Sponsons. */
  slotLabel?: string
  replaces?: { name: string; count: number; points: number }[]
  caps?: { choices: string[]; max: number; each: number; perModels?: number }[]
  /** Limits on named wargear this choice shares with other choices, as a cyclone counting among heavy weapons. */
  joint?: { choices: string[]; max: number }[]
  /** The squad answers this once for all of it, however many models carry it. */
  uniform: boolean
  owner: { id: string; name: string; profile: string | null } | null
  kind?: 'enhancement' | 'upgrade'
  options: {
    id: string
    name: string
    pieces?: string[]
    pieceCounts?: { name: string; count: number }[]
    points: number
    count: number
    min: number
    max: number
    default?: boolean
    mutableMin?: boolean
    wholeSquad?: true
    replacements?: { choiceKey: string; optionId: string }[]
    description?: string | null
    keywordRules?: Datasheet['keywordRules']
    combat?: CombatFacts | null
    reminder?: ReminderSuggestion
    /** The id of the list's detachment an enhancement or upgrade belongs to, where the price could tell. */
    detachment?: string
    /** The VS Data ability an enhancement or upgrade is, by the frozen maps, whose summary it shows. */
    vsDataId?: string
    /** The IDs an alert saved before VS Data names it by (`savedEnhancementIds`). */
    mergedIds?: readonly string[]
  }[]
}

export type LoadoutOption = LoadoutChoice['options'][number]

export type LoadoutModel = ModelKind

export type LoadoutUnit = {
  entryId: string
  name: string
  points: number
  size: { min: number; max: number; models: number; options?: number[]; resizable: boolean }
  toggles: { key: string; name: string; selected: boolean }[]
  choices: LoadoutChoice[]
  models: LoadoutModel[]
  /** Enhancements the unit carries without a choice, as its Detachment gives them. */
  fixedEnhancements?: Pick<
    LoadoutOption,
    'id' | 'name' | 'points' | 'description' | 'keywordRules' | 'detachment' | 'vsDataId' | 'mergedIds'
  >[]
}

export type WeaponProfileData = Datasheet['profiles'][number]

export function unmodeledGrantedWeapons(
  profiles: readonly WeaponProfileData[],
  models: readonly LoadoutModel[],
  choices: readonly LoadoutChoice[],
) {
  const modeled = new Set(
    models
      .flatMap((model) => [...model.fixed.map((piece) => piece.name), ...model.rows.flatMap((row) => row.pieces ?? [row.name])])
      .map((name) => wargearKey(name)),
  )
  const granted = new Set(
    choices
      .filter((choice) => choice.kind)
      .flatMap((choice) =>
        choice.options.filter((option) => option.count > 0).flatMap((option) => option.pieceCounts?.map((piece) => piece.name) ?? []),
      )
      .map((name) => wargearKey(name)),
  )
  return profiles.filter(
    (profile) =>
      upgradedFrom(profile.id) !== undefined ||
      (weaponProfileNames(profile).some((name) => granted.has(wargearKey(name))) &&
        !weaponProfileNames(profile).some((name) => modeled.has(wargearKey(name)))),
  )
}

type UnitOption = VsDataUnit['options'][number]

/**
 * The options a row's wargear comes from, as VS Data writes them: those offering most of its pieces, of the model the
 * option names where the unit has a model of that name, so a leader's option stays off the same weapon its troops take,
 * and none whose wording its steppers contradict.
 */
export function loadoutInstructions(
  row: Pick<ModelRow, 'name' | 'pieces'>,
  model: LoadoutModel,
  models: readonly LoadoutModel[],
  options: readonly UnitOption[],
  unit: { choices: readonly LoadoutChoice[]; models: number },
): UnitOption[] {
  return matchedInstructions(row, model, models, options).filter(
    (option) => !optionContradictions(option, model, models, unit.choices, unit.models).length,
  )
}

/** The options a row's wargear comes from, as `loadoutInstructions` finds them, whether or not the steppers agree. */
export function matchedInstructions(
  row: Pick<ModelRow, 'name' | 'pieces'>,
  model: LoadoutModel,
  models: readonly LoadoutModel[],
  options: readonly UnitOption[],
): UnitOption[] {
  const names = row.pieces ?? [row.name]
  const candidates = options.flatMap((option) => {
    const carriers = option.carrier ? models.filter((candidate) => sameModel(candidate.name, option.carrier!)) : []
    if (carriers.length && !carriers.includes(model)) return []
    // A choice of several pieces, as "Big Skorcha and Kustom Choppa", counts each piece the row holds.
    const pieces = new Set(option.choices.flatMap((choice) => choice.split(' and ')).map((piece) => wargearKey(wargearBaseName(piece))))
    const matches = names.filter((name) => pieces.has(wargearKey(name))).length
    return matches ? [{ option, matches }] : []
  })
  const best = Math.max(0, ...candidates.map((candidate) => candidate.matches))
  return candidates.filter((candidate) => candidate.matches === best).map((candidate) => candidate.option)
}

/**
 * A row's choice in Praetorium's own words, from the steppers' own options, for a row whose VS Data option they
 * contradict: what the model can take there, as "Neophyte can take Flamer, Webber or Autogun.".
 */
export function catalogueInstruction(row: ModelRow, model: LoadoutModel, choices: readonly LoadoutChoice[]): string | null {
  const choice = loadoutRowSources(row, choices)[0]?.choice
  const names = [...new Set(choice?.options.map((option) => option.name) ?? [])]
  if (!choice || names.length < (choice.optional ? 1 : 2)) return null
  const listed = names.length < 2 ? names[0]! : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`
  return `${model.name} can take ${listed}.`
}

const pieceKey = (name: string) => wargearKey(wargearBaseName(name))

/**
 * Where an option's wording would contradict the steppers beside it, which follow the catalogue: a choice no stepper of
 * the unit offers, a piece it replaces that the model does not carry by default (a model a choice stands for already
 * took the swap), or a cap on one choice above what its steppers can reach at the unit's size.
 */
export function optionContradictions(
  option: UnitOption,
  model: LoadoutModel,
  models: readonly LoadoutModel[],
  choices: readonly LoadoutChoice[],
  unitModels: number,
): string[] {
  const rowPieces = (owner: LoadoutModel) => (row: ModelRow) => modelRowPieces(row, owner.rows)
  const pieces = (name: string) => name.split(' and ')
  const offered = new Set(
    [
      ...choices.flatMap((choice) => choice.options.flatMap((candidate) => [candidate.name, ...(candidate.pieces ?? [])])),
      ...models.flatMap((kind) => [
        ...kind.name.split(/ w\/ | with /).slice(1),
        ...kind.fixed.map((piece) => piece.name),
        ...kind.rows.flatMap(rowPieces(kind)),
      ]),
    ]
      .flatMap((name) => [name, ...pieces(name)])
      .map(pieceKey),
  )
  const carried = new Set(
    [
      ...model.fixed.map((piece) => piece.name),
      ...model.rows.filter((row) => loadoutRowSources(row, choices).some(({ option: source }) => source.default)).flatMap(rowPieces(model)),
    ]
      .flatMap((name) => [name, ...pieces(name)])
      .map(pieceKey),
  )
  const standsForChoice = model.members.some((member) => member.choiceKey !== null)
  return [
    ...option.choices.flatMap((choice) =>
      offered.has(pieceKey(choice)) || pieces(choice).every((piece) => offered.has(pieceKey(piece)))
        ? []
        : [`offers ${choice}, which no stepper offers`],
    ),
    ...(standsForChoice ? [] : (option.replaces ?? [])).flatMap(([piece]) =>
      carried.has(pieceKey(piece)) ? [] : [`replaces ${piece}, which this model does not carry`],
    ),
    ...(option.caps ?? []).flatMap((cap) => {
      if (cap.choices.length !== 1) return []
      const wanted = pieces(cap.choices[0]!).map(pieceKey)
      const row = model.rows.find((candidate) => {
        const held = rowPieces(model)(candidate).map(pieceKey)
        return held.length === wanted.length && wanted.every((piece) => held.includes(piece))
      })
      const limit = row && Math.max(0, ...loadoutRowSources(row, choices).map(({ option: source }) => source.max))
      const allowed = cap.max * (cap.perModels ? Math.floor(unitModels / cap.perModels) : 1)
      // A stepper's maximum only bounds a choice; the roster check may still refuse fewer, so only a lower one contradicts.
      return row && limit !== undefined && limit < allowed
        ? [`caps ${cap.choices[0]} at ${allowed} where the steppers stop at ${limit}`]
        : []
    }),
  ]
}

const sameModel = (name: string, carrier: string) => new RegExp(`^${escapeRegExp(carrier)}s?$`, 'i').test(name)

type LoadoutRowSource = { choice: LoadoutChoice; option: LoadoutOption }

/** The choice keyed `key` and its option `id`, when the choices hold both. */
export function findOption<C extends { key: string; options: readonly { id: string }[] }>(
  choices: readonly C[],
  key: string | null | undefined,
  id: string | null | undefined,
): { choice: C; option: C['options'][number] } | null {
  const choice = choices.find((candidate) => candidate.key === key)
  const option = choice?.options.find((candidate) => candidate.id === id)
  return choice && option ? { choice, option } : null
}

export const loadoutRowSources = (row: ModelRow, choices: readonly LoadoutChoice[]): LoadoutRowSource[] =>
  modelRowSources(row).flatMap((source) => findOption(choices, source.choiceKey, source.optionId) ?? [])

const optionCount =
  (choices: readonly LoadoutChoice[]) =>
  ({ choiceKey, optionId }: ModelRowSource) =>
    findOption(choices, choiceKey, optionId)?.option.count ?? 0

export const loadoutRowCount = (row: ModelRow, choices: readonly LoadoutChoice[]) => modelRowCount(row, optionCount(choices))

export const loadoutFixedCount = (model: LoadoutModel, piece: LoadoutModel['fixed'][number], choices: readonly LoadoutChoice[]) =>
  modelFixedCount(model, piece, optionCount(choices))

function loadoutRowBand(row: ModelRow, profiles: readonly WeaponProfileData[]) {
  const matched = weaponProfilesFor(row, profiles)
  if (matched.some((profile) => profile.type === 'Ranged Weapons')) return 'ranged'
  if (matched.some((profile) => profile.type === 'Melee Weapons')) return 'melee'
  return `choice:${row.choiceKey}`
}

export function replacementChoice(
  row: ModelRow,
  model: LoadoutModel,
  choices: readonly LoadoutChoice[],
  models: number,
): LoadoutChoice | null {
  if (loadoutRowCount(row, choices) >= models) return null
  for (const candidate of model.rows) {
    if (candidate === row || !candidate.pieces?.some((piece) => sameWargear(row.name, piece))) continue
    const selected = loadoutRowSources(candidate, choices).find(
      ({ choice, option }) => choice.owner && choice.room === 1 && choice.chosen === option.id,
    )
    if (selected) return selected.choice
  }
  return null
}

export function choiceRemoval(choice: LoadoutChoice, option: LoadoutOption, replacesAnotherRow: boolean): string | null {
  if (option.count <= 0 || choice.chosen !== option.id) return null
  return choice.optional || (choice.owner && replacesAnotherRow) ? '' : null
}

export const canAddPooledOption = (option: LoadoutOption, donor?: LoadoutRowSource) =>
  option.count < option.max ||
  Boolean(
    donor &&
    option.replacements?.some((replacement) => replacement.choiceKey === donor.choice.key && replacement.optionId === donor.option.id),
  )

/** What a change to one option leaves every option in its group holding. */
export type SpreadCounts = Record<string, number>

/** A counter press folded against the counts that the pick holds when it runs. */
export type SpreadUpdate = (counts: SpreadCounts) => SpreadCounts | null

/**
 * The counts a press folds against: what the pick saved for the group over what was built.
 *
 * Saved counts the group no longer has room for describe models a specialist has since
 * replaced, so the build shed them and folding against them would undo the wrong weapon.
 */
export function pressedCounts(
  choice: { room?: number; options: readonly { id: string; count: number }[] },
  saved?: SpreadCounts,
): SpreadCounts {
  const built = Object.fromEntries(choice.options.map((option) => [option.id, option.count]))
  const savedTotal = Object.values(saved ?? {}).reduce((total, count) => total + count, 0)
  return choice.room !== undefined && savedTotal > choice.room ? built : { ...built, ...saved }
}

/** Prefer the catalogue's ordinary allocation before taking a specialist's place. */
export const donorPriority = (left: LoadoutOption, right: LoadoutOption) =>
  Number(Boolean(right.default)) - Number(Boolean(left.default)) || right.count - left.count

export function changedDraftSpreadCounts(
  current: Readonly<Record<string, Readonly<Record<string, number>>>> | undefined,
  evaluated: Readonly<Record<string, Readonly<Record<string, number>>>> | undefined,
) {
  const changed = Object.entries(current ?? {}).filter(([key, counts]) => {
    const previous = evaluated?.[key]
    return (
      !previous ||
      Object.keys(counts).length !== Object.keys(previous).length ||
      Object.entries(counts).some(([id, count]) => previous[id] !== count)
    )
  })
  return changed.length ? Object.fromEntries(changed) : undefined
}

/**
 * A VS pick's drafted option and model counts that the evaluated pick does not yet hold, as spreads keyed like its loadout's
 * choices; every choice either pick holds is listed, so one the draft let go of reads 0.
 */
export function changedDraftVsCounts(current: VsPick, evaluated: VsPick | undefined) {
  type Counts = Readonly<Record<string, Readonly<Record<string, number>>>>
  const now: Counts = { ...current.options, [VS_MODELS]: current.models }
  const before: Counts = { ...evaluated?.options, [VS_MODELS]: evaluated?.models ?? {} }
  const filled = (counts: Counts) =>
    Object.fromEntries(
      [...new Set([...Object.keys(now), ...Object.keys(before)])].map((key) => [
        key,
        Object.fromEntries(
          [...new Set([...Object.keys(now[key] ?? {}), ...Object.keys(before[key] ?? {})])].map((id) => [id, counts[key]?.[id] ?? 0]),
        ),
      ]),
    )
  return changedDraftSpreadCounts(filled(now), filled(before))
}

export function withDraftSpreadCounts(
  choices: readonly LoadoutChoice[],
  spreads: Readonly<Record<string, Readonly<Record<string, number>>>> | undefined,
): LoadoutChoice[] {
  return choices.map((choice) => {
    const counts = spreads?.[choice.key]
    if (!counts) return choice
    return {
      ...choice,
      options: choice.options.map((option) => (Object.hasOwn(counts, option.id) ? { ...option, count: counts[option.id] ?? 0 } : option)),
    }
  })
}

/** Editing shows every available option; a finished roster shows only what is held. */
export function showLoadoutEntry(count: number, showOptions: boolean) {
  return showOptions || count > 0
}

export const weaponPieceMatches = (pieceName: string, profileName: string) =>
  sameWargear(pieceName, profileName) || wargearKey(pieceName) === wargearKey(profileName, true)

const sameProfile = (profile: WeaponProfileData) =>
  JSON.stringify({ name: profile.name.trim().toLocaleLowerCase(), type: profile.type, values: profile.values })

export function uniqueWeaponProfiles(profiles: readonly WeaponProfileData[]) {
  return uniqueBy(profiles, sameProfile)
}

/** One profile per weapon the unit carries, counting every model that holds it whichever kind of model it is. */
export function weaponTotals(profiles: readonly WeaponProfileData[]) {
  return [...groupBy(profiles, sameProfile).values()].map((same) => ({
    ...same[0]!,
    count: same.reduce((total, profile) => total + (profile.count ?? 1), 0),
  }))
}

export const weaponProfileNames = (profile: WeaponProfileData) =>
  profile.equipmentName ? [profile.name, profile.equipmentName] : [profile.name]

export function weaponProfilesFor(
  option: { name: string; pieces?: readonly string[] },
  profiles: readonly WeaponProfileData[],
): WeaponProfileData[] {
  const found = namedProfiles(option, profiles)
  if (found.length || option.pieces?.length) return found
  // A name the loose match misses, as one spelt with other punctuation or listed in the spelling table, matches by wargear key.
  const keys = new Set([wargearKey(option.name), ...bsdataSpellings(option.name)])
  return uniqueWeaponProfiles(profiles.filter((profile) => weaponProfileNames(profile).some((name) => keys.has(wargearKey(name)))))
}

function namedProfiles(option: { name: string; pieces?: readonly string[] }, profiles: readonly WeaponProfileData[]) {
  return uniqueWeaponProfiles(
    option.pieces?.length
      ? option.pieces.flatMap((name) =>
          profiles.filter((profile) => weaponProfileNames(profile).some((candidate) => weaponPieceMatches(name, candidate))),
        )
      : profilesNamedBy(option.name, profiles),
  )
}

/**
 * The profiles an option's name describes, leaving out a weapon whose name only shows up inside a longer
 * weapon's: a "Heavy onslaught gatling cannon" does not also carry the "Onslaught gatling cannon".
 */
function profilesNamedBy(optionName: string, profiles: readonly WeaponProfileData[]) {
  const matched = profiles.filter((profile) => weaponProfileNames(profile).some((name) => optionNameMatches(optionName, name)))
  const bases = new Set(matched.flatMap((profile) => weaponProfileNames(profile).map((name) => normalizeName(wargearBaseName(name)))))
  return matched.filter((profile) =>
    weaponProfileNames(profile).some((name) => {
      const base = normalizeName(wargearBaseName(name))
      const rest = [...bases]
        .filter((longer) => longer.length > base.length && longer.includes(base))
        .reduce((left, longer) => left.replaceAll(longer, ' '), normalizeName(optionName))
      return rest === normalizeName(optionName) || rest.includes(base)
    }),
  )
}

/** Whether a weapon, given every profile it has, is a piece a battle names. */
export const profilesCarry = (profiles: readonly WeaponProfileData[], piece: string) =>
  profiles.some((profile) => weaponProfileNames(profile).some((name) => weaponPieceMatches(piece, name)))

/** Whether a loadout row holds a piece a battle names: one of its own pieces, never a longer name containing it. */
export const rowCarries = (row: { name: string; pieces?: readonly string[] }, piece: string) =>
  (row.pieces?.length ? row.pieces : [row.name]).some((held) => weaponPieceMatches(held, piece))

// VS Data curls the apostrophe in a name such as "Exarch’s Dragon fusion gun" that the catalogue's profile keeps straight.
const normalizeName = (name: string) =>
  name
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .trim()
    .toLocaleLowerCase()
    .replaceAll(/\s+/g, '')
    .replaceAll(/[‘’]/g, "'")

export const sameName = (one: string, other: string) => normalizeName(one) === normalizeName(other)

/**
 * Whether a wargear option and a profile or rule are the same thing.
 *
 * Either may be the longer name: the option can be a pairing that contains the rule's
 * name, and the profile can be the option plus a mode — parenthesised, or marked and
 * suffixed the way the source prints a missile launcher's "➤ Missile Launcher - Frag".
 */
export function optionNameMatches(optionName: string, candidateName: string) {
  const option = normalizeName(optionName)
  const candidate = normalizeName(candidateName)
  const baseCandidate = normalizeName(wargearBaseName(candidateName))
  const modeOf = candidate.startsWith(option) ? candidate.slice(option.length) : null
  return (
    candidate === option ||
    (modeOf !== null && /^[^\p{L}\p{N}]/u.test(modeOf)) ||
    option.includes(candidate) ||
    option.includes(baseCandidate)
  )
}

export const defaultFirst = <T extends { default?: boolean }>(entries: readonly T[]) =>
  entries.toSorted((one, other) => Number(Boolean(other.default)) - Number(Boolean(one.default)))

export function orderedModelWargear(model: LoadoutModel, choices: readonly LoadoutChoice[], weapons: readonly WeaponProfileData[]) {
  return ordered(
    defaultFirst([
      ...model.fixed.map((entry) => ({ name: entry.name, fixed: entry, default: true })),
      ...model.rows.flatMap((row) => {
        const pieces = modelRowPieces(row, model.rows)
        return (row.separatePieces ? pieces.map((name) => ({ name, pieces: [name] })) : [{ name: row.name, pieces }]).map((entry) => ({
          ...entry,
          row,
          default: loadoutRowSources(row, choices).some(({ option }) => option.default),
        }))
      }),
    ]),
    weapons,
    (entry) => ('row' in entry && !entry.row.separatePieces ? `choice:${entry.row.choiceKey}` : `wargear:${entry.name}`),
  )
}

export function ordered<T extends { name: string }>(
  entries: readonly T[],
  weapons: readonly WeaponProfileData[],
  clusterOf: (entry: T) => string,
) {
  return [...groupBy(entries, clusterOf).values()]
    .map((cluster) => ({ melee: isMelee(cluster[0]!.name, weapons), entries: cluster }))
    .toSorted((one, other) => Number(one.melee) - Number(other.melee))
    .flatMap((cluster) => cluster.entries)
}

// A combi-weapon has a melee profile and is still a gun, so what it also does cannot
// decide where it goes.
const isMelee = (name: string, weapons: readonly WeaponProfileData[]) =>
  profilesNamedBy(name, weapons).some((weapon) => weapon.type === 'Melee Weapons') &&
  !profilesNamedBy(name, weapons).some((weapon) => weapon.type === 'Ranged Weapons')

/**
 * The questions the unit answers as a whole, in the order a datasheet asks them.
 *
 * What it fights with first, then what else it carries: an Overlord picks his blade
 * before he decides about the resurrection orb, which is the order the datasheet
 * prints and the order the question actually gets asked in. A group is a weapon group
 * when any of its options has a profile, since the point of the group is usually that
 * one of them is a weapon and another is not.
 */
export function orderedChoices<T extends { options: readonly { name: string }[] }>(
  choices: readonly T[],
  weapons: readonly WeaponProfileData[],
) {
  const band = (choice: T) => {
    const names = choice.options.map((option) => option.name)
    if (!names.some((name) => profilesNamedBy(name, weapons).length)) return 2
    return names.every((name) => isMelee(name, weapons)) ? 1 : 0
  }
  return choices
    .map((choice, at) => ({ choice, at, band: band(choice) }))
    .toSorted((one, other) => one.band - other.band || one.at - other.at)
    .map((entry) => entry.choice)
}

/**
 * Every model in the squad holding the same option, which is what a uniform group is.
 *
 * The group is still one slot per model, so answering it is still a spread — it is the
 * question that is asked once, not the wargear that is issued once.
 */
export const wholeSquadTakes = (choice: LoadoutChoice, optionId: string): SpreadCounts =>
  Object.fromEntries(choice.options.map((option) => [option.id, option.id === optionId ? choice.room : 0]))

const takenIn = (choice: LoadoutChoice) => choice.options.reduce((total, option) => total + option.count, 0)

/**
 * Whether a group may simply give a slot up, or has to hand it to one of its own.
 *
 * A squad of ten always holds ten weapons, so putting one down means picking another
 * up. A group the datasheet only offers — two of the five may take a special weapon —
 * is under no such obligation, and moving the slot sideways there arms a squadmate the
 * player never asked to arm.
 */
const shedsSlot = (choice: LoadoutChoice) => choice.optional || takenIn(choice) < choice.room

/**
 * A group the squad divides between its options, a count at a time.
 *
 * The group is always full — every model carries something — so adding one of an
 * option takes one off whichever option has the most to give. That is what the
 * datasheet says in words: each model may replace its blaster with a carbine.
 */
export function spreadHandlers(choice: LoadoutChoice, saved?: SpreadCounts) {
  const taken = takenIn(choice)
  const held = (counts: SpreadCounts, option: LoadoutOption) => counts[option.id] ?? 0
  const total = (counts: SpreadCounts) => choice.options.reduce((sum, option) => sum + held(counts, option), 0)
  const priority = (counts: SpreadCounts) => (left: LoadoutOption, right: LoadoutOption) =>
    Number(Boolean(right.default)) - Number(Boolean(left.default)) || held(counts, right) - held(counts, left)
  const pressed = pressedCounts(choice, saved)
  const offered = (update: SpreadUpdate): SpreadUpdate | undefined => (update(pressed) ? update : undefined)

  const more = (option: LoadoutOption) =>
    offered((counts) => {
      const current = held(counts, option)
      if (current >= option.max) return null
      if (total(counts) < choice.room) return { [option.id]: current + 1 }
      const giving = choice.options
        .filter(
          (candidate) =>
            candidate.id !== option.id &&
            (held(counts, candidate) > candidate.min || (candidate.mutableMin && held(counts, candidate) > 0)),
        )
        .toSorted(priority(counts))[0]
      return giving ? { [option.id]: current + 1, [giving.id]: held(counts, giving) - 1 } : null
    })

  const less = (option: LoadoutOption) =>
    offered((counts) => {
      const current = held(counts, option)
      if (current <= option.min) return null
      if (choice.optional || total(counts) < choice.room) return { [option.id]: current - 1 }
      // A full group has to hand the freed slot to a sibling, and only one still
      // under its own cap can take it. Nine bolt rifles and a special weapon cannot
      // become ten bolt rifles.
      const receiving = choice.options
        .filter((candidate) => candidate.id !== option.id && held(counts, candidate) < candidate.max)
        .toSorted(priority(counts))[0]
      return receiving ? { [option.id]: current - 1, [receiving.id]: held(counts, receiving) + 1 } : null
    })

  return { taken, more, less }
}

/** Why a disabled add cannot take one more of an option, in the counts the player sees. */
export function increaseBlocked(choice: LoadoutChoice, option: LoadoutOption) {
  if (option.count >= option.max) return `Max ${option.max}`
  const taken = takenIn(choice)
  return taken >= choice.room ? `Group full: ${taken}/${choice.room}` : null
}

/** A press that folds a change into a group's live counts, or nothing to press. */
export function changeBy(update: SpreadUpdate | undefined, key: string, onSpread: (key: string, update: SpreadUpdate) => void) {
  return update ? () => onSpread(key, update) : undefined
}

/**
 * Turn a result drawn from the priced answer into the equivalent live change.
 *
 * `freed` bodies left groups nested under this one in the same press; caps were read
 * against the smaller room the group had while they stood there, so they grow by it.
 */
export function relativeSpread(choice: LoadoutChoice, wanted: SpreadCounts, freed = 0): SpreadUpdate {
  const deltas = Object.fromEntries(
    Object.entries(wanted).map(([id, count]) => [id, count - (choice.options.find((option) => option.id === id)?.count ?? 0)]),
  )
  return (counts) => {
    const next = Object.fromEntries(Object.entries(deltas).map(([id, delta]) => [id, (counts[id] ?? 0) + delta]))
    // A sibling's pick can lower a cap below what an option already holds, as a shield
    // does to the pistols it replaces; those models may still be given up one at a time.
    const valid = Object.entries(next).every(([id, count]) => {
      const option = choice.options.find((candidate) => candidate.id === id)
      return count >= 0 && (count <= (option?.max ?? 0) + freed || (deltas[id] ?? 0) <= 0)
    })
    return valid ? next : null
  }
}

/** A press's group changes as live updates, each group given the room its nested groups freed. */
export function poolChangeUpdates(change: PoolChange, choices: readonly LoadoutChoice[]): [string, SpreadUpdate][] {
  const lowered = (key: string, counts: SpreadCounts) => {
    const choice = choices.find((candidate) => candidate.key === key)
    return Object.entries(counts).reduce(
      (total, [id, count]) => total + Math.max(0, (choice?.options.find((option) => option.id === id)?.count ?? 0) - count),
      0,
    )
  }
  return change.flatMap(([key, counts]) => {
    const choice = choices.find((candidate) => candidate.key === key)
    if (!choice) return []
    const freed = change.reduce((total, [other, held]) => total + (other.startsWith(`${key}/`) ? lowered(other, held) : 0), 0)
    return [[key, relativeSpread(choice, counts, freed)]]
  })
}

/** Whether an option is one of the bodies this card counts, rather than wargear on one. */
export const addsModel = (model: LoadoutModel, source: LoadoutRowSource) =>
  model.members.some((member) => member.choiceKey === source.choice.key && member.id === source.option.id)

/** The counts a press leaves behind, group by group. */
export type PoolChange = [string, SpreadCounts][]

/** How many models of this kind the unit holds, read from the choices its members point at. */
export function modelCount(model: LoadoutModel, choices: readonly LoadoutChoice[]) {
  return model.members.reduce((total, member) => {
    if (!member.choiceKey) return total + member.baseCount
    return total + (findOption(choices, member.choiceKey, member.id)?.option.count ?? 0)
  }, 0)
}

/**
 * Giving and taking a weapon on one card, where every row draws on the same bodies.
 *
 * Every weapon this kind of model counts by is one of its bodies holding that weapon,
 * so they all draw on the same pool however the catalogue files them. Rebalancing
 * within a single group would leave a veteran unable to put down a pyrecannon and pick
 * his bolt rifle back up, because the two are written in different places.
 */
export function poolHandlers(model: LoadoutModel, choices: readonly LoadoutChoice[], weapons: readonly WeaponProfileData[]) {
  const count = modelCount(model, choices)
  const rowCount = (row: ModelRow) => loadoutRowCount(row, choices)
  const bandOf = (row: ModelRow) => loadoutRowBand(row, weapons)
  const participates = (row: ModelRow, choiceKey: string) => row.choiceKey === choiceKey || modelRowPieces(row, model.rows).length > 0
  const shared = model.rows.flatMap((row) =>
    loadoutRowSources(row, choices).flatMap((found) => (found.choice.room > 1 || found.choice.carried ? [{ row, ...found }] : [])),
  )
  type Entry = (typeof shared)[number]

  const factoredMove = (row: ModelRow, adding: boolean): PoolChange | null | undefined => {
    const sources = loadoutRowSources(row, choices)
    const choice = sources[0]?.choice
    if (!choice || sources.some((source) => source.choice !== choice)) return undefined
    const ids = new Set(sources.map((source) => source.option.id))
    const sharedSource = sources.some(({ option }) =>
      model.rows.some(
        (other) =>
          other !== row && modelRowSources(other).some((source) => source.choiceKey === choice.key && source.optionId === option.id),
      ),
    )
    if (!sharedSource || choice.options.some((option) => !option.pieces?.length)) return undefined

    const targets = adding
      ? sources.filter(({ option }) => option.count < option.max)
      : sources.filter(({ option }) => option.count > option.min)
    const others = choice.options.filter((option) => !ids.has(option.id))
    const candidates = adding
      ? targets.flatMap(({ option: target }) =>
          others.filter((donor) => donor.count > donor.min || (donor.mutableMin && donor.count > 0)).map((donor) => ({ target, donor })),
        )
      : targets.flatMap(({ option: donor }) => others.filter((target) => target.count < target.max).map((target) => ({ target, donor })))
    const withoutRow = (pieces: readonly string[]) => pieces.filter((piece) => !sameWargear(piece, row.name))
    const distance = ({ target, donor }: (typeof candidates)[number]) => {
      const from = adding ? donor.pieces! : withoutRow(donor.pieces!)
      const to = adding ? withoutRow(target.pieces!) : target.pieces!
      return (
        from.filter((piece) => !to.some((candidate) => sameWargear(piece, candidate))).length +
        to.filter((piece) => !from.some((candidate) => sameWargear(piece, candidate))).length
      )
    }
    const overlap = ({ target, donor }: (typeof candidates)[number]) => {
      const from = adding ? donor.pieces! : withoutRow(donor.pieces!)
      const to = adding ? withoutRow(target.pieces!) : target.pieces!
      return from.filter((piece) => to.some((candidate) => sameWargear(piece, candidate))).length
    }
    const moved = candidates.toSorted(
      (left, right) =>
        distance(left) - distance(right) ||
        overlap(right) - overlap(left) ||
        Number(Boolean(right.target.default)) - Number(Boolean(left.target.default)) ||
        right.donor.count - left.donor.count,
    )[0]
    return moved ? [[choice.key, { [moved.target.id]: moved.target.count + 1, [moved.donor.id]: moved.donor.count - 1 }]] : null
  }

  const move = (from: readonly Entry[], to: readonly Entry[]): PoolChange => {
    const wanted = new Map<string, SpreadCounts>()
    for (const [entry, delta] of [...from.map((one) => [one, -1] as const), ...to.map((one) => [one, 1] as const)]) {
      const counts = wanted.get(entry.choice.key) ?? {}
      counts[entry.option.id] = entry.option.count + delta
      wanted.set(entry.choice.key, counts)
    }
    for (const [entry, delta, others] of [
      ...from.map((source) => [source, -1, to] as const),
      ...to.map((source) => [source, 1, from] as const),
    ]) {
      const carrier = model.members.find((member) => member.id === entry.choice.owner?.id && member.choiceKey)
      if (!carrier || !others.some((other) => addsModel(model, other) && other.option.id !== carrier.id)) continue
      const held = findOption(choices, carrier.choiceKey, carrier.id)?.option.count ?? 0
      for (const choice of choices) {
        if (choice.owner?.id !== carrier.id || wanted.has(choice.key)) continue
        if (delta < 0 ? takenIn(choice) < held : choice.optional || takenIn(choice) > held) continue
        const sibling = choice.options
          .filter((option) => (delta < 0 ? option.count > 0 : option.count < option.max))
          .toSorted(donorPriority)[0]
        if (sibling) wanted.set(choice.key, { [sibling.id]: sibling.count + delta })
      }
    }
    withSquadBodies(wanted, from, to)
    return [...wanted]
  }

  const carrierOf = (choice: LoadoutChoice) => {
    const member = model.members.find((candidate) => candidate.id === choice.owner?.id && candidate.choiceKey)
    const found = findOption(choices, member?.choiceKey, member?.id)
    return found && { group: found.choice, option: found.option }
  }
  const enclosingSquad = (key: string) =>
    choices
      .filter((candidate) => key.startsWith(`${candidate.key}/`) && model.members.some((member) => member.choiceKey === candidate.key))
      .toSorted((one, other) => other.key.length - one.key.length)[0]

  /**
   * The squad group's own counts for a weapon that brings or takes a body with it.
   *
   * Arming an absent carrier, or adding a specialist filed in a group nested under the
   * squad, puts a model in the squad that its group never counted; the build makes room
   * by dropping a default model.
   */
  const withSquadBodies = (wanted: Map<string, SpreadCounts>, from: readonly Entry[], to: readonly Entry[]) => {
    const countIn = (group: LoadoutChoice, option: LoadoutOption) => wanted.get(group.key)?.[option.id] ?? option.count
    const set = (group: LoadoutChoice, option: LoadoutOption, next: number) =>
      wanted.set(group.key, { ...wanted.get(group.key), [option.id]: next })
    const nested = new Map<LoadoutChoice, number>()
    const pinned = new Set([...from, ...to].map((entry) => entry.option))
    for (const [entry, delta] of [...from.map((one) => [one, -1] as const), ...to.map((one) => [one, 1] as const)]) {
      const carrier = carrierOf(entry.choice)
      if (carrier) {
        const held = carrier.option.count
        const taken = entry.choice.options.reduce((total, option) => total + countIn(entry.choice, option), 0)
        // Each carrier holds one of a group it may not leave empty, so an optional carrier
        // arrives with its weapon and leaves with it; an optional group only needs one there.
        const target = entry.choice.optional ? Math.max(held, Math.min(taken, 1)) : carrier.option.min === 0 ? taken : Math.max(held, taken)
        if (target === held) continue
        set(carrier.group, carrier.option, target)
        pinned.add(carrier.option)
        nested.set(carrier.group, nested.get(carrier.group) ?? 0)
        continue
      }
      const squad = addsModel(model, entry) ? enclosingSquad(entry.choice.key) : undefined
      if (squad) nested.set(squad, (nested.get(squad) ?? 0) + delta)
    }
    for (const [squad, arriving] of nested) {
      let excess = squad.options.reduce((total, option) => total + countIn(squad, option), 0) - (squad.room - arriving)
      if (excess < 0 && squad.optional) continue
      // Caps were read against the room before this change, so they grow with the room a leaving body frees.
      const adjustable = squad.options
        .filter((option) => !pinned.has(option))
        .map((option) => ({ ...option, count: countIn(squad, option), max: option.max - Math.min(0, arriving) }))
        .filter((option) => (excess > 0 ? option.count > option.min : option.count < option.max))
        .toSorted(donorPriority)
      for (const option of adjustable) {
        if (!excess) break
        const step = excess > 0 ? Math.min(excess, option.count - option.min) : Math.max(excess, option.count - option.max)
        set(squad, option, option.count - step)
        excess -= step
      }
    }
  }
  const sameSource = (one: Entry, other: Entry) => one.choice.key === other.choice.key && one.option.id === other.option.id

  /** Another of the same choice's options to trade with, by `donorPriority`. */
  const sibling = (entry: Entry, adding: boolean) =>
    shared
      .filter(
        (other) =>
          other.choice === entry.choice &&
          !sameSource(other, entry) &&
          (adding ? other.option.count > other.option.min : canAddPooledOption(other.option)),
      )
      .toSorted((one, other) => donorPriority(one.option, other.option))[0]

  const spend = (taker: Entry): PoolChange | null => {
    if (taker.choice.ownSlot) {
      if (takenIn(taker.choice) < taker.choice.room) return canAddPooledOption(taker.option) ? move([], [taker]) : null
      const donor = sibling(taker, true)
      return donor && canAddPooledOption(taker.option, donor) ? move([donor], [taker]) : null
    }
    // A group with no room left gives up one of its own: the veteran holding the
    // pyrecannon is the one who puts it down for a heavy bolter, and asking a
    // squadmate with a bolt rifle instead would put a second special weapon in a
    // squad allowed one.
    const kin = shared.filter((entry) => entry.choice.key === taker.choice.key)
    const full = takenIn(taker.choice) >= taker.choice.room
    if (taker.choice.multiplePerModel) {
      if (!canAddPooledOption(taker.option)) return null
      if (!full) return move([], [taker])
      if (taker.choice.optional) return null
      const donor = kin
        .filter((entry) => !sameSource(entry, taker) && entry.option.count > entry.option.min)
        .toSorted((one, other) => donorPriority(one.option, other.option))[0]
      return donor ? move([donor], [taker]) : null
    }
    const band = bandOf(taker.row)
    const sharesPool = (row: ModelRow) => row.choiceKey === taker.choice.key || bandOf(row) === band
    const poolsWithTaker = (row: ModelRow) => sharesPool(row) && participates(row, taker.choice.key)
    const pool =
      full && !addsModel(model, taker) ? kin : shared.filter((entry) => !entry.choice.multiplePerModel && poolsWithTaker(entry.row))
    const occupied = model.rows
      .filter((row) => poolsWithTaker(row) && !findOption(choices, row.choiceKey, row.optionId)?.choice.multiplePerModel)
      .reduce((total, row) => total + rowCount(row), 0)
    // A model option with room joins the squad; it does not replace another
    // specialist on this card. The squad's model group supplies the body.
    if (!full && addsModel(model, taker) && canAddPooledOption(taker.option)) return move([], [taker])
    const giver = pool
      .filter((entry) => !sameSource(entry, taker) && entry.option.count > 0 && canAddPooledOption(taker.option, entry))
      .toSorted((one, other) => donorPriority(one.option, other.option))[0]
    if (!full && occupied < count) return canAddPooledOption(taker.option) ? move([], [taker]) : null
    if (giver) return move([giver], [taker])
    if (!full) return canAddPooledOption(taker.option) ? move([], [taker]) : null
    // Nobody on this card can make way, as the standard bearer's card holds no Scions,
    // so the squad's own model group gives up a body the way its heading would.
    const donor = addsModel(model, taker)
      ? taker.choice.options
          .filter((option) => option.id !== taker.option.id && (option.count > option.min || (option.mutableMin && option.count > 0)))
          .toSorted(donorPriority)[0]
      : undefined
    return donor && canAddPooledOption(taker.option)
      ? [[taker.choice.key, { [taker.option.id]: taker.option.count + 1, [donor.id]: donor.count - 1 }]]
      : null
  }

  const free = (giver: Entry) => {
    if (giver.option.count <= 0 || giver.option.count <= giver.option.min) return null
    if (giver.choice.ownSlot) {
      if (takenIn(giver.choice) > (giver.choice.least ?? 0)) return move([giver], [])
      const taker = sibling(giver, false)
      return taker ? move([giver], [taker]) : null
    }
    if (giver.choice.multiplePerModel) {
      if (takenIn(giver.choice) > (giver.choice.least ?? 0)) return move([giver], [])
      const taker = shared
        .filter((entry) => entry.choice === giver.choice && !sameSource(entry, giver) && canAddPooledOption(entry.option))
        .toSorted((one, other) => donorPriority(one.option, other.option))[0]
      return taker ? move([giver], [taker]) : null
    }
    const requiredSlot = !giver.choice.optional && !addsModel(model, giver) && takenIn(giver.choice) <= Math.min(giver.choice.room, count)
    const taker = shared
      .filter((entry) => !entry.choice.multiplePerModel)
      .filter((entry) => !requiredSlot || entry.option.default)
      .filter((entry) => participates(entry.row, giver.choice.key))
      .filter((entry) => entry.choice.key === giver.choice.key || bandOf(entry.row) === bandOf(giver.row))
      .filter((entry) => !sameSource(entry, giver) && canAddPooledOption(entry.option, giver))
      .toSorted((one, other) => donorPriority(one.option, other.option))[0]
    // A group that has to stay full hands the slot to one of its own, and a group that
    // does not hands it back to the loadout the catalogue starts the squad with. Where
    // a group is nothing but specialists — the two Plague Marines who may take a
    // special weapon — there is nobody to hand it to, and arming a squadmate the
    // player never asked to arm is not what putting a weapon down means.
    const handed = taker && (!shedsSlot(giver.choice) || taker.option.default)
    return handed ? move([giver], [taker]) : requiredSlot ? null : move([giver], [])
  }

  /** The change a row's button makes, or nothing when that row cannot give or take. */
  const press = (decide: (entry: Entry) => PoolChange | null) => (row: ModelRow) => {
    for (const entry of shared.filter((candidate) => candidate.row === row)) {
      const changes = decide(entry)
      if (changes) return changes
    }
    return null
  }

  const pooledSpend = press(spend)
  const pooledFree = press(free)
  const factoredOr = (row: ModelRow, adding: boolean, fallback: (row: ModelRow) => PoolChange | null) => {
    const moved = factoredMove(row, adding)
    return moved === undefined ? fallback(row) : moved
  }
  return {
    spend: (row: ModelRow) => factoredOr(row, true, pooledSpend),
    free: (row: ModelRow) => factoredOr(row, false, pooledFree),
  }
}

const extraAttacks = (profile: WeaponProfileData) => profile.values.some((value) => /extra attacks/i.test(value.value))

const isRanged = (profile: WeaponProfileData) => profile.type === 'Ranged Weapons'
const isMeleeProfile = (profile: WeaponProfileData) => profile.type === 'Melee Weapons'

/** How many of a profile's weapon one of a row holds: a pair of sponsons holds two of its heavy flamer. */
const rowHolds = (row: ModelRow, profile: WeaponProfileData) => {
  const piece = row.pieces?.find((name) => weaponProfileNames(profile).some((candidate) => weaponPieceMatches(name, candidate)))
  return piece ? modelRowPieceCount(row, piece) : 1
}

/**
 * How many of each weapon a kind of model holds, by its name's wargear key, how many of those have a place, the places,
 * and the pieces of wargear whose profiles read as that name.
 */
type SlotTally = Map<string, { held: number; placed: number; labels: string[]; owners: string[] }>

function tally(slots: SlotTally, profile: WeaponProfileData, count: number, labels: readonly string[]) {
  // A profile owned by a named piece, as a plasma pistol's "Plasma weapon (Pistol)", is that piece's row. Owners compare
  // by their whole name, as a hull cannon's and a turret cannon's read alike once shortened to a key.
  const owner = profile.equipmentName?.trim().toLowerCase() ?? ''
  for (const key of new Set(weaponProfileNames(profile).map((name) => wargearKey(name)))) {
    const now = slots.get(key) ?? { held: 0, placed: 0, labels: [], owners: [] }
    slots.set(key, {
      held: now.held + count,
      placed: now.placed + (labels.length ? count : 0),
      labels: [...new Set([...now.labels, ...labels])],
      owners: [...new Set([...now.owners, owner])],
    })
  }
}

/**
 * The places a weapon is in, said after its name and count, only where every copy was taken through a labelled choice,
 * so a place never stands beside copies that are elsewhere, as those a model starts with; and only where its name reads
 * as one piece of wargear, so rows whose names read alike never share their places.
 */
const slotsOf =
  (...tallies: SlotTally[]) =>
  (name: string) => {
    const found = tallies.flatMap((slots) => slots.get(wargearKey(name)) ?? [])
    const labels = [...new Set(found.flatMap((one) => one.labels))]
    const held = found.reduce((total, one) => total + one.held, 0)
    const pieces = new Set(found.flatMap((one) => one.owners))
    return labels.length && pieces.size === 1 && found.reduce((total, one) => total + one.placed, 0) === held
      ? labels.join(', ')
      : undefined
  }

/** Each kind of model with the weapons its card shows it carrying, profiled as the list modifies them. */
function carriedByModel(unit: Pick<LoadoutUnit, 'models' | 'choices'>, available: readonly WeaponProfileData[]) {
  return unit.models.flatMap((model) => {
    const count = modelCount(model, unit.choices)
    if (!count) return []
    const slots: SlotTally = new Map()
    const weapons = weaponTotals(
      orderedModelWargear(model, unit.choices, available).flatMap((entry) => {
        const pieces = 'fixed' in entry ? undefined : entry.pieces
        const carried = 'fixed' in entry ? loadoutFixedCount(model, entry.fixed, unit.choices) : loadoutRowCount(entry.row, unit.choices)
        if (!carried) return []
        // A taken option is in its own choice's place, where every source taking it has one. A weapon the model starts with
        // has none: its place waits on the fixed-wargear positions.
        const taken = 'row' in entry ? loadoutRowSources(entry.row, unit.choices).filter(({ option }) => option.count > 0) : []
        const labels = taken.every(({ choice }) => choice.slotLabel) ? taken.map(({ choice }) => choice.slotLabel!) : []
        return weaponProfilesFor({ name: entry.name, pieces }, available).map((profile) => {
          const held = carried * ('row' in entry ? rowHolds(entry.row, profile) : 1)
          tally(slots, profile, held, labels)
          return { ...profile, count: held }
        })
      }),
    )
    return [{ key: model.members.map((member) => member.id).join('/'), name: model.name, count, weapons, slots }]
  })
}

/**
 * What a read-only loadout shows: every gun the unit fires in one list, and its melee
 * weapons by the kind of model carrying them only where that answers something. A model
 * fights with one melee weapon unless it has [EXTRA ATTACKS], so `choose` marks models
 * holding more than one, and a unit where none do reads as one list.
 *
 * The cards say who carries what, the same as the roster card; `equipped` adds only what
 * no card holds, such as an enhancement's weapon, which goes to the only kind of model
 * when there is one and otherwise stands apart under no name.
 */
export function viewedWeapons(
  unit: Pick<LoadoutUnit, 'models' | 'choices' | 'size'>,
  available: readonly WeaponProfileData[],
  equipped: readonly WeaponProfileData[],
  /** `slotLabels: false` says no place at all, as a battle's loadout, whose counts are its survivors'. */
  { slotLabels = true }: { slotLabels?: boolean } = {},
) {
  const kinds = withoutUpgradedCopies(carriedByModel(unit, available), equipped)
  // A VS pick whose choices can't arm its catalogue tree equips the tree's default, so a default its card shows replaced,
  // as a Tempestor Aquilon's sentry flamer, is still in `equipped`. Only a replaced default no taken piece still holds
  // stays out, under each spelling the profile may use: an untaken option names a weapon another model may hold, as an
  // Apothecary's chainsword beside his squad's.
  const keysOf = (name: string) => [wargearKey(name), ...bsdataSpellings(name)]
  const fielded = unit.models.filter((model) => modelCount(model, unit.choices))
  const held = new Set(
    fielded
      .flatMap((model) => [
        ...model.fixed.filter((piece) => loadoutFixedCount(model, piece, unit.choices)).map((piece) => piece.name),
        ...model.rows.filter((row) => loadoutRowCount(row, unit.choices)).flatMap((row) => modelRowPieces(row, model.rows)),
      ])
      .flatMap(keysOf),
  )
  const replaced = fielded
    .flatMap((model) => model.fixed.filter((piece) => !loadoutFixedCount(model, piece, unit.choices)).map((piece) => piece.name))
    .flatMap(keysOf)
    .filter((key) => !held.has(key))
  const placed = new Set([
    ...replaced,
    ...kinds.flatMap((kind) => kind.weapons.flatMap(weaponProfileNames)).map((name) => wargearKey(name)),
  ])
  const unplaced = weaponTotals(equipped).filter((profile) => !weaponProfileNames(profile).some((name) => placed.has(wargearKey(name))))
  const carried = kinds.length ? weaponTotals([...kinds.flatMap((kind) => kind.weapons), ...unplaced]) : weaponTotals(equipped)
  const slotOf = slotLabels ? slotsOf(...kinds.map((kind) => kind.slots)) : slotsOf()
  const whole = { key: 'unit', name: '', count: unit.size.models, weapons: carried.filter(isMeleeProfile), slotOf }
  const meleeKinds = kinds.flatMap((kind) => {
    const weapons = kind.weapons.filter(isMeleeProfile)
    return weapons.length ? [{ ...kind, weapons, slotOf: slotLabels ? slotsOf(kind.slots) : slotsOf() }] : []
  })
  const unplacedMelee = unplaced.filter(isMeleeProfile)
  const [only, ...others] = meleeKinds
  const groups = !meleeKinds.length
    ? [whole]
    : !unplacedMelee.length
      ? meleeKinds
      : only && !others.length
        ? [{ ...only, weapons: [...only.weapons, ...unplacedMelee] }]
        : [...meleeKinds, { key: 'unplaced', name: '', count: 0, weapons: unplacedMelee, slotOf: slotsOf() }]
  const answered = groups.map((group) => ({ ...group, choose: group.count > 0 && meleeHeld(group.weapons) > group.count }))
  return {
    ranged: carried.filter(isRanged),
    melee: answered.some((group) => group.choose) ? answered : [{ ...whole, choose: false }],
    /** The places a weapon was taken for across the unit; each melee group says its own kind of model's. */
    slotOf,
  }
}

/**
 * The model whose card shows the copy an Enhancement improves, with that copy's profiles: the first carrying the weapon
 * it stands beside. None where no card carries it, whose weapons then list it in a row of its own.
 */
export function improvedOnCard<Model extends LoadoutModel>(
  unit: { models: readonly Model[]; choices: LoadoutUnit['choices'] },
  available: readonly WeaponProfileData[],
  equipped: readonly WeaponProfileData[],
) {
  const improved = equipped.filter((profile) => upgradedFrom(profile.id) !== undefined)
  const printed = new Set(improved.map((profile) => upgradedFrom(profile.id)))
  const model = unit.models.find((candidate) =>
    carriedByModel({ models: [candidate], choices: unit.choices }, available).some(({ weapons }) =>
      weapons.some((profile) => printed.has(profile.id)),
    ),
  )
  return model && { model, improved }
}

/**
 * Hands the improved copy's profiles to the first row holding its weapon, and to no other, so a card holding the weapon in
 * two places improves one of them. Made afresh for each drawing of a card, whose rows ask in the order they are drawn.
 */
export function improvedOnce(improved: readonly WeaponProfileData[] | undefined, available: readonly WeaponProfileData[]) {
  let left = improved ?? []
  return (row: { name: string; pieces?: readonly string[] }, count: number) => {
    if (!count || !left.length) return undefined
    const held = new Set(weaponProfilesFor(row, available).map((profile) => profile.id))
    if (!left.some((profile) => held.has(upgradedFrom(profile.id)!))) return undefined
    const given = left
    left = []
    return given
  }
}

/**
 * Each kind's weapons less the copy an Enhancement improves, which `equipped` holds on a line of its own
 * (`withWeaponUpgrade`), so a weapon the cards count twice reads as one improved and one as printed.
 */
function withoutUpgradedCopies(kinds: ReturnType<typeof carriedByModel>, equipped: readonly WeaponProfileData[]) {
  const upgraded = new Set(equipped.flatMap((profile) => upgradedFrom(profile.id) ?? []))
  return kinds.map((kind) => {
    const weapons = kind.weapons.flatMap((profile) => {
      if (!upgraded.delete(profile.id)) return [profile]
      const count = (profile.count ?? 1) - 1
      return count > 0 ? [{ ...profile, count }] : []
    })
    return { ...kind, weapons }
  })
}

/** How many melee weapons a kind of model holds that compete to be the one it fights with. */
function meleeHeld(weapons: readonly WeaponProfileData[]) {
  return choiceOfMelee(weapons).reduce((total, modes) => total + (modes[0]?.count ?? 1), 0)
}

/** The melee weapons a model fights with one of, each with its profiles: those without [EXTRA ATTACKS]. */
const choiceOfMelee = (weapons: readonly WeaponProfileData[]) =>
  weaponProfileGroups(weapons).filter((modes) => modes.some((profile) => !extraAttacks(profile)))

/** Whether a battle's line of models holds more of these melee weapons than it has models, so one of them chooses. */
export function lineChoosesMelee(line: Pick<ModelLine, 'models' | 'wargear'>, weapons: readonly WeaponProfileData[]) {
  const choice = choiceOfMelee(weapons)
  const held = line.wargear.filter((piece) => choice.some((modes) => profilesCarry(modes, piece.name)))
  return held.reduce((total, piece) => total + piece.count, 0) > line.models
}

export type Band = 'Ranged' | 'Melee' | 'Wargear'

export const BANDS: readonly Band[] = ['Ranged', 'Melee', 'Wargear']

export const bandOf = (name: string, weapons: readonly WeaponProfileData[]): Band => {
  const matching = weaponProfilesFor({ name }, weapons)
  if (matching.some((profile) => profile.type === 'Ranged Weapons')) return 'Ranged'
  if (matching.some((profile) => profile.type === 'Melee Weapons')) return 'Melee'
  return 'Wargear'
}
