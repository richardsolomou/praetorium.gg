import { attachedHost, attachedUnits } from './attachedUnits'
import { refuse } from './battlePrimitives'
import type { HeldWargear, LoggedCommand, ModelLine, PlayerId, Refusal, SubmittedUnit, UnitState } from './battle'
import { commandTarget } from './battleSides'
import { changedFormation, grantDeployment, isFirstHalf, isSecondHalf, type UnitFormation, unitFormationRefusal } from './battleUnits'
import { matchesKeywordSelector } from './keywords'
import { nicknamedUnit } from './unitNotes'
import { sameWargear } from './wargearNames'

/** `selectors` match unit keywords; `oneHalfKeeps` names abilities only one half keeps. */
export type SplitsUnit = { selectors: string[]; oneHalfKeeps?: string[] }

/**
 * The first half starts in the transport, with `models` by the original's model lines (or one count without lines) and
 * `joined` beside it; without `keeps`, both halves keep every ability.
 */
export type UnitSplit = { transportKey: string; models: number[]; joined: string[]; keeps?: 1 | 2 }

type SplitArmy = Parameters<typeof unitFormationRefusal>[1]
type SplitTable = Parameters<typeof unitFormationRefusal>[0]

const secondHalfKey = (units: readonly Pick<UnitState, 'key'>[], key: string) => `${units.findIndex((unit) => unit.key === key)}-half-2`

export const splitsThisUnit = (transport: Pick<UnitState, 'splitsUnit'>, unit: { keywords?: readonly string[] }) =>
  Boolean(transport.splitsUnit?.selectors.some((selector) => matchesKeywordSelector(selector, unit.keywords ?? [])))

/** In list order. */
export const splittingTransports = <T extends Pick<UnitState, 'splitsUnit'>>(units: readonly T[], unit: Pick<SubmittedUnit, 'keywords'>) =>
  units.filter((transport) => splitsThisUnit(transport, unit))

/**
 * Only a battle fielding a list with a splitting transport can hold a squad apart from a Leader still standing with its
 * other half.
 */
export const splittablePicks = (units: readonly SubmittedUnit[], picks: readonly { entryId: string }[]) =>
  picks.flatMap((pick, at) => {
    const unit = units.find((candidate) => candidate.key === `${at}-${pick.entryId}`)
    return unit && splittingTransports(units, unit).length ? [at] : []
  })

/** By the log's standing `split-unit` commands for the army fielded at `rosterSeq`. */
export function splitUnitPicks(
  log: readonly LoggedCommand[],
  playerId: PlayerId,
  rosterSeq: number,
  picks: readonly { entryId: string }[],
) {
  const undone = new Set(log.flatMap(({ command }) => (command.kind === 'undo' ? [command.target] : [])))
  const splits = new Map<string, boolean>()
  for (const { seq, by, command } of log) {
    if (seq <= rosterSeq || undone.has(seq) || commandTarget(command, by) !== playerId) continue
    if (command.kind === 'attach-roster') break
    if (command.kind === 'split-unit') splits.set(command.unitKey, command.split !== null)
  }
  return picks.flatMap((pick, at) => (splits.get(`${at}-${pick.entryId}`) ? [at] : []))
}

/** Spread over the original's lines, so each half gets as many of every kind as it can. */
export function evenSplit(original: Pick<SubmittedUnit, 'models' | 'modelLines'>): number[] {
  const sizes = original.modelLines?.map((line) => line.models) ?? [original.models]
  const first = Math.ceil(original.models / 2)
  const models = sizes.map((size) => Math.floor(size / 2))
  let left = first - models.reduce((total, count) => total + count, 0)
  // An odd line's spare model goes to the first half until it is full, in the list's order.
  return models.map((count, at) => {
    if (left <= 0 || sizes[at]! % 2 === 0) return count
    left -= 1
    return count + 1
  })
}

/** Whole, on the battlefield, and with nothing setup gave it since. */
function refielded(unit: SubmittedUnit | UnitState | (SubmittedUnit & Pick<UnitState, 'splitFrom'>)): UnitState {
  const {
    embarkedIn: _transport,
    startingEmbarkRefused: _refused,
    deployedAtRollOff: _rollOff,
    postDeploymentReserve: _reserve,
    picked = [],
    destroyedSeqs: _seqs,
    ...fielded
  } = unit as UnitState
  const given = picked.flatMap(({ ability, added }) => (added ? [ability as string] : []))
  const without = <T extends string>(held: T[]) => held.filter((ability) => !given.includes(ability))
  return {
    ...fielded,
    ...(given.length && fielded.formationOptions ? { formationOptions: without(fielded.formationOptions) } : {}),
    ...(given.length && fielded.prebattleRules ? { prebattleRules: without(fielded.prebattleRules) } : {}),
    destroyed: false,
    deployed: true,
    formation: 'battlefield',
    alive: unit.models,
    damage: 0,
    ...(unit.modelLines ? { lines: unit.modelLines.map((line) => ({ alive: line.models, damage: 0 })) } : {}),
  }
}

/** Units attached to either half are attached to the whole one again. */
function rejoinedUnits(units: readonly UnitState[], original: SubmittedUnit): UnitState[] {
  const second = secondHalfKey(units, original.key)
  const members = new Set([original.key, second].flatMap((key) => attachedUnits(units, key).map((unit) => unit.key)))
  return units.flatMap((unit) => {
    if (unit.key === second) return []
    if (unit.key === original.key) return [refielded(original)]
    if (!members.has(unit.key)) return [unit]
    return [refielded(unit.attachedTo === second ? { ...unit, attachedTo: original.key } : unit)]
  })
}

/**
 * Its models' own where each carries the same number, or all of a piece fewer carry than there are models, which the list
 * leaves on either half.
 */
function halfPiece({ name, count, records }: HeldWargear, models: number, taken: number): HeldWargear[] {
  if (!taken) return []
  if (taken === models) return [{ name, count, ...(records ? { records } : {}) }]
  if (records) {
    const distributed = records.map((record) => {
      if (record.count % models === 0) return { ...record, count: (record.count / models) * taken }
      return { ...record, either: true as const }
    })
    return [recordedPiece(name, distributed)]
  }
  return count % models === 0 ? [{ name, count: (count / models) * taken }] : [{ name, count, either: true }]
}

function recordedPiece(name: string, records: NonNullable<HeldWargear['records']>): HeldWargear {
  return {
    name,
    count: records.reduce((sum, record) => sum + record.count, 0),
    records,
    ...(records.some((record) => record.either) ? { either: true as const } : {}),
  }
}

function recordedHalfWargear(
  name: string,
  records: NonNullable<HeldWargear['records']>,
  original: SubmittedUnit,
  lines: readonly ModelLine[] | undefined,
  models: number,
): HeldWargear[] {
  const contents = (rows: readonly ModelLine[] | undefined) => rows?.flatMap((line) => line.wargear.flatMap((piece) => piece.records ?? []))
  const whole = contents(original.modelLines)
  const half = contents(lines)
  const apportioned = records.flatMap<NonNullable<HeldWargear['records']>[number]>(({ id, count, unitCount = 0 }) => {
    if (!whole || !half) {
      const carried = count - unitCount
      return [
        ...(carried
          ? halfPiece({ name, count: carried }, original.models, models).map((part) => ({ id, count: part.count, either: part.either }))
          : []),
        ...(unitCount ? [{ id, count: unitCount, either: true as const }] : []),
      ]
    }
    const unplaced = count - whole.reduce((sum, part) => sum + (part.id === id ? part.count : 0), 0)
    return [...half.filter((part) => part.id === id), ...(unplaced > 0 ? [{ id, count: unplaced, either: true as const }] : [])]
  })
  return apportioned.length ? [recordedPiece(name, apportioned)] : []
}

function halfWargear(original: SubmittedUnit, lines: readonly ModelLine[] | undefined, models: number): HeldWargear[] | undefined {
  // Legacy model lines may be stored alongside a unit's typed totals, even though no IDs place kit on those lines.
  const recordedLines = original.modelLines?.every((line) => line.loadout || line.wargear.some(({ records }) => records?.length)) ?? true
  return original.wargear?.flatMap(({ records, ...piece }): HeldWargear[] => {
    if (records && recordedLines) return recordedHalfWargear(piece.name, records, original, lines, models)
    if (!original.modelLines || !lines) return halfPiece(piece, original.models, models)
    const heldBy = (held: readonly ModelLine[]): HeldWargear[] =>
      held.flatMap((line) => line.wargear.filter((candidate) => sameWargear(candidate.name, piece.name)))
    const total = (held: readonly HeldWargear[]) => held.reduce((sum, { count }) => sum + count, 0)
    // The lines settle who carries it only where they account for every one the unit has.
    if (total(heldBy(original.modelLines)) !== piece.count) return [{ ...piece, either: true }]
    const held = heldBy(lines)
    const count = total(held)
    return count ? [{ name: piece.name, count, ...(held.some(({ either }) => either) ? { either: true as const } : {}) }] : []
  })
}

function halfOf(original: SubmittedUnit, half: 1 | 2, key: string, split: UnitSplit, rule: SplitsUnit | undefined, joined: UnitState[]) {
  const taken = (whole: number, at: number) => (half === 1 ? (split.models[at] ?? 0) : whole - (split.models[at] ?? 0))
  const modelLines = original.modelLines?.map((line, at) => {
    const models = taken(line.models, at)
    return { ...line, models, wargear: line.wargear.flatMap((piece) => halfPiece(piece, line.models, models)) }
  })
  const models = modelLines ? modelLines.reduce((total, line) => total + line.models, 0) : taken(original.models, 0)
  const wargear = halfWargear(original, modelLines, models)
  const without = split.keeps !== undefined && split.keeps !== half ? rule?.oneHalfKeeps : undefined
  const names = joined.map((unit) => nicknamedUnit(unit.name, unit.nickname))
  const { kindLines: _kinds, ...fielded } = original
  return refielded({
    ...fielded,
    key,
    name: `${original.name}, half ${half}`,
    points: half === 1 ? Math.ceil(original.points / 2) : Math.floor(original.points / 2),
    models,
    ...(modelLines ? { modelLines } : {}),
    ...(wargear ? { wargear } : {}),
    // Each row names one attached unit, so two of a name are told apart by taking one name a row.
    ...(original.joined
      ? {
          joined: original.joined.filter(({ name }) => {
            const at = names.indexOf(name)
            if (at < 0) return false
            names.splice(at, 1)
            return true
          }),
        }
      : {}),
    ...(without && original.cpGains ? { cpGains: original.cpGains.filter(({ ability }) => !without.includes(ability)) } : {}),
    splitFrom: { key: original.key, ...(without ? { without: [...without] } : {}) },
  })
}

/** The second half goes after every unit of the list. */
function halvedUnits(whole: readonly UnitState[], original: SubmittedUnit, split: UnitSplit): UnitState[] {
  const second = secondHalfKey(whole, original.key)
  const rule = whole.find((unit) => unit.key === split.transportKey)?.splitsUnit
  const joined = attachedUnits(whole, original.key).filter((unit) => unit.key !== original.key)
  const first = joined.filter((unit) => split.joined.includes(unit.key))
  const rest = joined.filter((unit) => !split.joined.includes(unit.key))
  const units = whole.map((unit) => {
    if (unit.key === original.key) return halfOf(original, 1, original.key, split, rule, first)
    return rest.includes(unit) && unit.attachedTo === original.key ? { ...unit, attachedTo: second } : unit
  })
  const place = (unit: UnitState) => units.findIndex((candidate) => candidate.key === unit.splitFrom!.key)
  const seconds = [...units.filter(isSecondHalf), halfOf(original, 2, second, split, rule, rest)]
  return [...units.filter((unit) => !isSecondHalf(unit)), ...seconds.toSorted((left, right) => place(left) - place(right))]
}

function placedUnits(
  units: readonly UnitState[],
  unitKey: string,
  formation: UnitFormation,
  transportKey?: string,
  redeployed = false,
): UnitState[] {
  const moving = new Set(attachedUnits(units, unitKey).map((unit) => unit.key))
  return units.map((unit) => (moving.has(unit.key) ? changedFormation(unit, formation, redeployed, transportKey) : unit))
}

/** Paired as `unitFormationRefusal` judges a move. */
function tableWith(state: SplitTable, player: SplitArmy, units: readonly UnitState[]): [SplitTable, SplitArmy] {
  const army = { ...player, units }
  return [{ ...state, players: state.players.map((candidate) => (candidate === player ? army : candidate)) }, army]
}

/**
 * The first half embarks in the splitting transport; a changed split keeps each half's deployment picks and the second
 * half's place, or its redeploy, if it may still start there, while a first split or a rejoin clears the picks, as the unit picked is no
 * longer there.
 */
export function unitsAfterSplit(state: SplitTable, player: SplitArmy, original: SubmittedUnit, split: UnitSplit | null): UnitState[] {
  const whole = rejoinedUnits(player.units, original)
  if (!split) return whole
  const units = placedUnits(halvedUnits(whole, original, split), original.key, 'embarked', split.transportKey)
  const second = secondHalfKey(whole, original.key)
  for (const key of [original.key, second]) {
    const half = player.units.find((unit) => unit.key === key && unit.splitFrom)
    const attached = attachedUnits(units, key)
    for (const { rule, ability } of half?.picked ?? [])
      if (attached.some((unit) => unit.grantPicks?.some((offer) => offer.rule === rule)))
        for (const unit of attached) grantDeployment(unit, rule, ability)
  }
  const previous = player.units.find((unit) => unit.key === second)
  if (!previous || previous.formation === 'battlefield') return units
  const { formation, embarkedIn } = previous
  const redeploys = previous.postDeploymentReserve || undefined
  return unitFormationRefusal(...tableWith(state, player, units), { unitKey: second, formation, transportKey: embarkedIn, redeploys })
    ? units
    : placedUnits(units, second, formation, embarkedIn, redeploys)
}

/** A null `split` rejoins the halves; the setup screen asks this of the battle view too. */
export function unitSplitRefusal(state: SplitTable, player: SplitArmy, original: SubmittedUnit, split: UnitSplit | null): Refusal | null {
  if (state.status !== 'setup' || state.firstPlayerId)
    return refuse('battle-started', 'a unit is split or rejoined before the first-turn roll')
  if (!split)
    return player.units.some((unit) => unit.key === original.key && isFirstHalf(unit))
      ? null
      : refuse('unit-unchanged', 'the unit is not split')
  const whole = rejoinedUnits(player.units, original)
  const unit = whole.find((candidate) => candidate.key === original.key)
  if (!unit) return refuse('unknown-unit', 'that is not one of your units')
  if (unit.attachedTo !== undefined && attachedUnits(whole, unit.key)[0] !== unit)
    return refuse('split-unavailable', 'a unit that joined another cannot be split')
  const transport = player.units.find((candidate) => candidate.key === split.transportKey)
  if (!transport || !splitsThisUnit(transport, original)) return refuse('split-unavailable', 'that transport cannot split this unit')
  if (player.units.some((other) => other.key !== original.key && isFirstHalf(other) && other.embarkedIn === transport.key))
    return refuse('split-unavailable', 'that transport already split another unit')
  if (split.keeps !== undefined && !transport.splitsUnit?.oneHalfKeeps)
    return refuse('split-unavailable', 'that transport leaves both halves every ability')
  const sizes = original.modelLines?.map((line) => line.models) ?? [original.models]
  if (split.models.length !== sizes.length || split.models.some((count, at) => !Number.isInteger(count) || count < 0 || count > sizes[at]!))
    return refuse('split-uneven', 'choose how many of each model start in the transport')
  const first = split.models.reduce((total, count) => total + count, 0)
  const second = original.models - first
  if (first < 1 || second < 1 || Math.abs(first - second) > 1) {
    const [more, fewer] = [Math.ceil(original.models / 2), Math.floor(original.models / 2)]
    return refuse('split-uneven', `the halves must be ${more} and ${fewer} models`)
  }
  const joined = attachedUnits(whole, original.key).filter((member) => member.key !== original.key)
  const goes = (key: string) => split.joined.includes(key)
  if (new Set(split.joined).size !== split.joined.length || split.joined.some((key) => !joined.some((member) => member.key === key)))
    return refuse('split-unavailable', 'only units attached to this one go with a half')
  if (joined.some(({ key, attachedTo }) => attachedTo !== original.key && attachedTo !== undefined && goes(key) !== goes(attachedTo)))
    return refuse('split-unavailable', 'units attached to each other go with the same half')
  return unitFormationRefusal(...tableWith(state, player, halvedUnits(whole, original, split)), {
    unitKey: original.key,
    formation: 'embarked',
    transportKey: transport.key,
  })
}

/** `originals` holds split units whole, as fielded. */
export function fieldedArmy(units: readonly UnitState[], originals: readonly SubmittedUnit[] = []): SubmittedUnit[] {
  const seconds = new Map(units.flatMap((unit) => (isSecondHalf(unit) ? [[unit.key, unit.splitFrom!.key] as const] : [])))
  return units.flatMap((unit) => {
    if (seconds.has(unit.key)) return []
    if (unit.splitFrom) return [originals.find((original) => original.key === unit.key) ?? unit]
    const host = unit.attachedTo === undefined ? undefined : seconds.get(unit.attachedTo)
    return [host === undefined ? unit : { ...unit, attachedTo: host }]
  })
}

/**
 * A split unit is one entry its joined units all name, though each stands with one half, so a half is read without the
 * other's units and a fallen half no longer holds its own.
 */
export function apartUnits(units: readonly UnitState[], reader?: UnitState): UnitState[] {
  const host = reader && attachedHost(units, reader)
  return units.filter((unit) => {
    const half = unit.attachedTo === undefined ? undefined : units.find((candidate) => candidate.key === unit.attachedTo)
    if (!half?.splitFrom) return false
    return half.destroyed || (host?.splitFrom?.key === half.splitFrom.key && host.key !== half.key)
  })
}

/**
 * `standing` counts the models still up rather than those the half began with; undefined where the list tells no models
 * apart.
 */
export const halfLines = (half: Pick<UnitState, 'modelLines' | 'lines'>, original: Pick<SubmittedUnit, 'modelLines'>, standing: boolean) =>
  original.modelLines?.map((line, at) => ({
    name: line.name,
    models: line.models,
    ...(line.loadout ? { loadout: line.loadout } : {}),
    alive: (standing ? half.lines?.[at]?.alive : half.modelLines?.[at]?.models) ?? 0,
  }))

/** By name: the abilities the other half kept, and the wargear only its models carry. */
export const lostToOtherHalf = (half: Pick<UnitState, 'splitFrom' | 'wargear'>, original: Pick<SubmittedUnit, 'wargear'> | undefined) =>
  half.splitFrom
    ? [
        ...(half.splitFrom.without ?? []),
        ...(original?.wargear ?? []).flatMap(({ name }) => (half.wargear?.some((piece) => sameWargear(piece.name, name)) ? [] : [name])),
      ]
    : []

export const heldWargearName = ({ name, either }: HeldWargear) => (either ? `${name} (either half)` : name)
