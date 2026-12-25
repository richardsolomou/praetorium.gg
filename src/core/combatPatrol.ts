import type { BuiltRoster, Roster, Stratagem, SubmittedUnit } from './battle'
import type { Datasheet } from './datasheet'
import type { RosterPick } from './roster'
import type { TextRoster } from './textRoster'
import type { ModelBase } from './vsDataConstruction'

/** One of a patrol's units, with the datasheet it prints where VS Data's release records one. */
export type PatrolUnit = {
  id: string
  name: string
  /** On the one unit that holds the Warlord. */
  warlord?: true
  /** Each kind of model with what one of them carries. */
  models: { name: string; count: number; wargear: { name: string; count: number }[]; wounds?: number; baseSize?: ModelBase }[]
  sheet?: Datasheet
}

/** A patrol a list can take, each Enhancement with the VS Data ID a list saves. */
export type CombatPatrol = {
  /** The Detachment ID a list saves for it (`savedPatrolId`). */
  id: string
  name: string
  units: PatrolUnit[]
  /** Each with the rule saying what it does (`PatrolRule`), where the release has one. */
  enhancements: { id: string; name: string; default?: true; rule?: string }[]
  /** Absent, as each Enhancement's rule and `stratagems` are, from a release that says nothing of what they do. */
  armyRules?: PatrolRule[]
  detachmentRules?: PatrolRule[]
  stratagems?: PatrolStratagem[]
}

/** A rule of a patrol, by the ID its summary is read by: matched play's own, or a patrol's marked as `patrolRuleId` does. */
export type PatrolRule = { id: string; name: string }
export type PatrolStratagem = Stratagem & { type: string | null }

const PATROL_RULE = 'patrol-rule:'
/**
 * The ID a rule only a patrol has is read by. Marked, so its summary is its patrol's part of the VS Data reads
 * (`vsDataPartOf`), which only a screen showing that patrol asks for, and never one of its faction's rules.
 */
export const patrolRuleId = ({ kind, id }: { kind: string; id: string }) => (kind === 'patrol-rule' ? `${PATROL_RULE}${id}` : id)
export const isPatrolRule = (id: string) => id.startsWith(PATROL_RULE)

/** Every rule a patrol and its units name, by the ID each summary is read by. */
export const patrolRuleIds = (patrol: CombatPatrol | null | undefined): string[] =>
  patrol
    ? [
        ...(patrol.armyRules ?? []).map(({ id }) => id),
        ...(patrol.detachmentRules ?? []).map(({ id }) => id),
        ...patrol.enhancements.flatMap(({ rule }) => rule ?? []),
        ...(patrol.stratagems ?? []).map(({ key }) => key),
        ...patrol.units.flatMap((unit) => unit.sheet?.abilities.flatMap(({ vsDataId }) => vsDataId ?? []) ?? []),
      ]
    : []

export const COMBAT_PATROL = 'Combat Patrol'

const PATROL = 'combat-patrol:'
/** The ID a list saves as its one Detachment: marked, so the list says it is a Combat Patrol wherever its IDs are read. */
export const savedPatrolId = (vsId: string) => `${PATROL}${vsId}`
export const patrolVsId = (id: string) => id.slice(PATROL.length)

type SavedList = { detachmentIds?: readonly string[] | null }

/**
 * The patrol a list takes, or null for any other list. Its Detachment is the only thing that says so: a patrol has no
 * points, and a size of 0 already means no size to the code that reads one.
 */
export const patrolIdOf = (list: SavedList | null | undefined): string | null =>
  list?.detachmentIds?.find((id) => id.startsWith(PATROL)) ?? null
export const isPatrolList = (list: SavedList | null | undefined) => patrolIdOf(list) !== null

/**
 * What a patrol list stores in the size every saved list must state. Nothing reads it, and an app from before Combat
 * Patrols takes such a list for one that fits no battle.
 */
export const PATROL_LIMIT = 0

/** The value a size filter or group files a list under: its points, or the patrols' own. */
export const PATROL_SIZE_KEY = 'combat-patrol'
export const listSizeKey = (list: SavedList & { limit: number }) => (isPatrolList(list) ? PATROL_SIZE_KEY : String(list.limit))

/** The one entry a patrol list saves, which holds the Enhancement chosen: its units are the patrol's own. */
export const patrolPick = (patrolId: string, enhancement?: string): RosterPick => ({
  entryId: patrolId,
  vs: { models: {}, options: {}, ...(enhancement ? { enhancement } : {}) },
})

/** What a list starts with: its patrol's one entry where it is a Combat Patrol, else nothing. */
export const startingPicks = (list: SavedList): RosterPick[] => {
  const id = patrolIdOf(list)
  return id ? [patrolPick(id)] : []
}

const defaultEnhancement = (patrol: CombatPatrol) => patrol.enhancements.find((each) => each.default) ?? patrol.enhancements[0]

/** The Enhancement a list plays: the one it saved, else the one its patrol starts with. */
export const patrolEnhancement = (patrol: CombatPatrol, picks: readonly Pick<RosterPick, 'vs'>[]) =>
  patrol.enhancements.find((each) => picks.some((pick) => pick.vs?.enhancement === each.id)) ?? defaultEnhancement(patrol)

export const patrolModels = (unit: PatrolUnit) => unit.models.reduce((total, model) => total + model.count, 0)

/** A patrol as its faction offers it. Every read of a faction carries these, so they say only how big it is (`listPatrol`). */
export type OfferedPatrol = { id: string; name: string; units: number; models: number }
export const offeredPatrol = ({ id, name, units }: CombatPatrol): OfferedPatrol => ({
  id,
  name,
  units: units.length,
  models: units.reduce((total, unit) => total + patrolModels(unit), 0),
})

/** A unit's wargear as its card lists it: each item with how many the whole unit has. */
export function patrolWargear(unit: PatrolUnit) {
  const held = new Map<string, number>()
  for (const model of unit.models)
    for (const item of model.wargear) held.set(item.name, (held.get(item.name) ?? 0) + item.count * model.count)
  return [...held].map(([name, count]) => ({ name, count }))
}

/** The wounds every model of the unit has, which its battle counts it by; none where they differ, which each line then says. */
const sharedWounds = ({ models }: PatrolUnit): { wounds?: number } => {
  const wounds = models[0]?.wounds
  return wounds && models.every((model) => model.wounds === wounds) ? { wounds } : {}
}

/**
 * The patrol's units as a battle freezes them. Each is keyed by its place in the patrol and names no datasheet, since VS
 * Data keeps no unit's ID and many run past the length a battle's log holds.
 */
const patrolUnits = (patrol: CombatPatrol): SubmittedUnit[] =>
  patrol.units.map((unit, at) => ({
    key: `${at}-patrol`,
    name: unit.name,
    points: 0,
    models: patrolModels(unit),
    ...sharedWounds(unit),
    ...(unit.models.length > 1
      ? {
          modelLines: unit.models.map((model) => ({
            name: model.name,
            models: model.count,
            ...(model.wounds && !sharedWounds(unit).wounds ? { wounds: model.wounds } : {}),
            wargear: model.wargear.map((item) => ({ name: item.name, count: item.count * model.count })),
          })),
        }
      : {}),
    group: 'other',
    warlord: unit.warlord === true,
    warlordEligible: unit.warlord === true,
    nonMatchedPlay: null,
    wargear: patrolWargear(unit),
    enhancements: [],
    upgrades: [],
    joined: [],
  }))

/**
 * The patrol's unit a battle froze `unit` from: the one at its place, or the only one of its name once the patrol's units
 * have moved. A battle freezes no stat line but wounds, as for any other unit, so its datasheet is this one's.
 */
export function fieldedPatrolUnit(
  patrol: Pick<CombatPatrol, 'units'> | null | undefined,
  unit: Pick<SubmittedUnit, 'key' | 'name'>,
): PatrolUnit | undefined {
  const placed = patrol?.units[Number.parseInt(unit.key, 10)]
  if (placed?.name === unit.name) return placed
  const named = patrol?.units.filter(({ name }) => name === unit.name) ?? []
  return named.length === 1 ? named[0] : undefined
}

/**
 * A Combat Patrol list as a battle fields it. It freezes no picks, which are what the simulator, a freeze and a copy of a
 * played army read units from: a patrol's units have no datasheet for any of them.
 */
export function patrolSnapshot(
  saved: { id: string; name: string; catalogueId: string; picks: readonly RosterPick[] },
  patrol: CombatPatrol,
  { revision, edition }: { revision: string; edition?: BuiltRoster['edition'] },
): Roster {
  const enhancement = patrolEnhancement(patrol, saved.picks)
  return {
    name: saved.name || patrol.name,
    id: saved.id,
    remindersEnabled: true,
    text: [
      `${COMBAT_PATROL}: ${patrol.name}`,
      ...(enhancement ? [`Enhancement: ${enhancement.name}`] : []),
      '',
      ...patrol.units.map((unit) => `${unit.name}${patrolModels(unit) > 1 ? ` (${patrolModels(unit)})` : ''}`),
    ].join('\n'),
    built: {
      catalogueId: saved.catalogueId,
      ...(edition ? { edition: { id: edition.id, name: edition.name, status: edition.status } } : {}),
      revision,
      limit: PATROL_LIMIT,
      detachment: patrol.name,
      detachments: [{ name: patrol.name, points: null }],
      disposition: null,
      dispositions: [],
      detachmentIds: [patrol.id],
      ...(enhancement ? { patrolEnhancement: enhancement.name } : {}),
      waivedRules: [],
      units: patrolUnits(patrol),
    },
  }
}

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()
const ENHANCEMENT_LINE = /^Enhancement: (.+)$/m
const EXPORTED = /^Exported with Praetorium\.gg v/m

/**
 * A Combat Patrol list as readable text, laid out as `toListText` lays out any other. It writes no points, and says it is
 * a Combat Patrol where another list says its size.
 */
export function patrolListText(
  list: { name: string; faction: string; picks: readonly Pick<RosterPick, 'vs'>[] },
  patrol: CombatPatrol,
  version: string,
): string {
  const enhancement = patrolEnhancement(patrol, list.picks)
  const lines = [oneLine(list.name) || oneLine(patrol.name), '', oneLine(list.faction), oneLine(patrol.name), COMBAT_PATROL]
  if (enhancement) lines.push(`Enhancement: ${oneLine(enhancement.name)}`)
  lines.push('', 'UNITS')
  for (const unit of patrol.units) {
    lines.push('', oneLine(unit.name), ...(unit.warlord ? ['  • Warlord'] : []))
    for (const model of unit.models)
      lines.push(
        `  • ${model.count}x ${oneLine(model.name)}`,
        ...model.wargear.map((item) => `     ◦ ${item.count * model.count}x ${oneLine(item.name)}`),
      )
  }
  lines.push('', `Exported with Praetorium.gg v${version}`)
  return `${lines.join('\n')}\n`
}

/** `patrolListText` read back: its army, its patrol and its Enhancement, which say all a Combat Patrol list saves. */
export function fromPatrolListText(text: string): TextRoster | null {
  const file = text.replaceAll('\r', '')
  if (!EXPORTED.test(file)) return null
  const [name, faction, patrol, size] = file.split('\n').filter((line) => line.trim())
  if (!name || !faction || !patrol || size?.trim() !== COMBAT_PATROL) return null
  return {
    name: name.trim(),
    faction: faction.trim(),
    detachment: null,
    disposition: null,
    limit: PATROL_LIMIT,
    native: true,
    units: [],
    patrol: { name: patrol.trim(), enhancement: ENHANCEMENT_LINE.exec(file)?.[1]?.trim() ?? null },
  }
}
