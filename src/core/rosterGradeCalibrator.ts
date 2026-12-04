/**
 * Builds the percentiles `rosterGradeCalibration` holds from measured tournament lists; the IO lives in
 * `scripts/calibrateRosterGrades.ts`.
 */
import { groupBy } from './collections'
import type { CalibratedSize, Peers } from './rosterGradeCalibration'
import {
  CATEGORIES,
  gradedTargets,
  placement,
  scoredMeasures,
  takesHalf,
  type GradedUnit,
  type MetricKey,
  type ReferenceTargetKey,
} from './rosterGrades'
import { seededRandom, shuffle } from './swiss'

export const CALIBRATED_SIZES = [600, 1000, 2000, 3000] as const satisfies readonly CalibratedSize[]
/** A catalogue or parent with fewer tournament lists than this is placed among every faction's. */
export const MIN_PEERS = 40
/** The share of tournament lists that must have a unit to take half of a target alone before lacking one is named. */
const EXPECTED_SHARE = 0.9
const DRAWS = 6

/** A tournament list, or one drawn from its units, at a battle size. */
export type CalibrationList = { catalogueName: string; size: CalibratedSize; units: readonly GradedUnit[] }

/** A generator seeded from text by its FNV-1a hash, so every run draws the same smaller lists from the same tournament lists. */
function textSeededRandom(seed: string) {
  let hash = 2166136261
  for (const character of seed) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return seededRandom(hash)
}

/**
 * Of six draws of a list's own units that each fill what they can of `limit` in a random order, the one with the
 * most units, as a player fits as much as they can into a small game. A unit stays with everything attached to it.
 */
function drawnList(units: readonly GradedUnit[], limit: number, random: () => number): GradedUnit[] {
  let best: GradedUnit[] = []
  for (let draw = 0; draw < DRAWS; draw++) {
    let spent = 0
    const kept = shuffle(units, random).filter((unit) => {
      if (spent + unit.points > limit) return false
      spent += unit.points
      return true
    })
    if (kept.length > best.length) best = kept
  }
  return best
}

/**
 * The units of a drawn list, each measured with a nearby unit's aura measured without it again where no drawn unit
 * brings that aura, as a list saved at that size would be.
 */
function withDrawnSupport(units: readonly GradedUnit[]): GradedUnit[] {
  // How many units of each name the drawn units' auras serve, so two namesakes keep two copies' help only with both drawn.
  const supported = new Map<string, number>()
  for (const name of units.flatMap((unit) => unit.supports ?? [])) supported.set(name, (supported.get(name) ?? 0) + 1)
  return units.map((unit) => {
    const [support] = unit.supportedBy ?? []
    if (!support) return unit
    const left = supported.get(unit.name) ?? 0
    supported.set(unit.name, left - 1)
    if (left > 0) return unit
    const { supportedBy: _supportedBy, ...rest } = unit
    return { ...rest, sustainedLoss: support.sustainedLoss, recovery: unit.recovery?.filter((rule) => rule !== support.rule) }
  })
}

/**
 * Every size's lists from the 2,000-point tournament lists: each list itself, a draw of it at 600 and 1,000
 * points, and, for Onslaught, the list with a 1,000-point draw from another list of its faction.
 */
export function calibrationLists(lists: readonly { id: string; catalogueName: string; units: readonly GradedUnit[] }[]) {
  const byCatalogue = groupBy(lists, (list) => list.catalogueName)
  return lists.flatMap((list): CalibrationList[] => {
    const random = textSeededRandom(list.id)
    const others = byCatalogue.get(list.catalogueName)!.filter((other) => other !== list)
    const partner = others[Math.floor(random() * others.length)]
    return [
      { catalogueName: list.catalogueName, size: 2000, units: list.units },
      { catalogueName: list.catalogueName, size: 1000, units: withDrawnSupport(drawnList(list.units, 1000, random)) },
      { catalogueName: list.catalogueName, size: 600, units: withDrawnSupport(drawnList(list.units, 600, random)) },
      ...(partner
        ? [
            {
              catalogueName: list.catalogueName,
              size: 3000 as const,
              units: [...list.units, ...withDrawnSupport(drawnList(partner.units, 1000, random))],
            },
          ]
        : []),
    ]
  })
}

/** A value at every fifth percentile, 0th to 100th, each one a value some list has, to two decimals. */
export function quantiles(values: readonly number[]): number[] {
  const sorted = values.toSorted((left, right) => left - right)
  return Array.from({ length: 21 }, (_, step) => Math.round(sorted[Math.round((step / 20) * (sorted.length - 1))]! * 100) / 100)
}

/** The peer groups a catalogue's lists belong to: every faction's, then the catalogue and each parent below the top level. */
function peerKeys(catalogueName: string) {
  const parts = catalogueName.split(' - ')
  return ['', ...parts.slice(1).map((_, index) => parts.slice(0, index + 2).join(' - '))]
}

const quantilesOf = <Key extends string>(keys: readonly Key[], values: (key: Key) => (number | null)[]) =>
  Object.fromEntries(
    keys.flatMap((key) => {
      const known = values(key).filter((value) => value !== null)
      return known.length ? [[key, quantiles(known)]] : []
    }),
  ) as Partial<Record<Key, number[]>>

/**
 * Peers for one group of lists at one size, placed as `rosterGrades` places a list: measure percentiles first,
 * then each list's category averages among them, then its average category percentile among those.
 */
function peersOf(lists: readonly CalibrationList[], size: CalibratedSize, everyone?: Peers): Peers {
  const scored = lists.map((list) => scoredMeasures(list.units, size))
  const metrics = [...new Set(scored.flatMap((measures) => Object.keys(measures) as MetricKey[]))]
  const measures = quantilesOf(metrics, (key) => scored.map((list) => list[key] ?? null))
  const averages = lists.map((list) => placement(list.units, size, { measures }, everyone).categories)
  const categories = quantilesOf(
    CATEGORIES.map((category) => category.key),
    (key) => averages.map((list) => list.find((category) => category.key === key)!.average),
  ) as Record<string, number[]>
  const overall = lists.flatMap((list) => placement(list.units, size, { measures, categories }, everyone).overall ?? [])
  return { measures, categories, overall: quantiles(overall) }
}

/** The targets at least nine in ten lists of a size have a unit to take half of alone. */
function expectedTools(lists: readonly CalibrationList[], size: CalibratedSize): ReferenceTargetKey[] {
  return gradedTargets(size)
    .filter(
      (target) => lists.filter((list) => list.units.some((unit) => takesHalf(unit, target.key))).length >= EXPECTED_SHARE * lists.length,
    )
    .map((target) => target.key)
}

/** The calibration table for every battle size, keyed as `rosterGradeCalibration` keys it. */
export function calibrate(lists: readonly CalibrationList[]) {
  const sized = (size: CalibratedSize) => lists.filter((list) => list.size === size && list.units.length)
  const expected = {} as Record<CalibratedSize, ReferenceTargetKey[]>
  const peers = {} as Record<CalibratedSize, Record<string, Peers>>
  for (const size of CALIBRATED_SIZES) {
    const groups = groupBy(
      sized(size).flatMap((list) => peerKeys(list.catalogueName).map((key) => [key, list] as const)),
      ([key]) => key,
    )
    expected[size] = expectedTools(sized(size), size)
    const listsOf = (key: string) => groups.get(key)!.map(([, list]) => list)
    const everyone = peersOf(listsOf(''), size)
    peers[size] = Object.fromEntries(
      [...groups]
        .filter(([key, members]) => key === '' || members.length >= MIN_PEERS)
        .toSorted(([left], [right]) => left.localeCompare(right))
        .map(([key]) => [key, key === '' ? everyone : peersOf(listsOf(key), size, everyone)]),
    )
  }
  return { expected, peers }
}
