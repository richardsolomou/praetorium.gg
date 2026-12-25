import { patrolRuleId, type PatrolUnit } from '../core/combatPatrol'
import { groupBy, uniqueBy } from '../core/collections'
import { coreAbilityName } from '../core/coreAbilityName'
import type { Datasheet } from '../core/datasheet'
import type { CombatPatrolData } from '../core/vsDataConstruction'
import { singleBaseSchema } from './vsData'
import { lineBaseText } from './vsDataBaseSizes'
import { vsUnitValues, vsWeaponValues, weaponModeName } from './vsDataProfiles'
import { vsWeaponLineProfile } from './vsCarrierProfiles'
import { printedUnitLine, withLimitedSaves } from './vsOnlySheet'

type UnitData = CombatPatrolData['units'][number]
type ModelData = UnitData['models'][number]

/**
 * A patrol's units with the datasheet each prints, which is its own: none is a `unit` record, so nothing else holds their
 * lines. Weapon keywords are spelled as `glossary` names them.
 */
export function patrolUnitsOf(units: CombatPatrolData['units'], glossary: readonly string[]): PatrolUnit[] {
  return units.map((unit) => {
    const sheet = patrolSheet(unit, units, glossary)
    return {
      id: unit.id,
      name: unit.name,
      ...(unit.warlord ? { warlord: unit.warlord } : {}),
      models: unit.models.map(({ name, count, wargear, profile }) => ({
        name,
        count,
        wargear,
        ...(profile?.wounds ? { wounds: profile.wounds } : {}),
        ...(baseOf(profile) ? { baseSize: baseOf(profile) } : {}),
      })),
      ...(sheet ? { sheet } : {}),
    }
  })
}

/** A patrol unit's datasheet in the shape every other unit's has; none from a release that records no stat line for it. */
function patrolSheet(unit: UnitData, units: readonly UnitData[], glossary: readonly string[]): Datasheet | undefined {
  const lines = unitLines(unit)
  if (!lines.length) return undefined
  const factionKeywords = new Set(unit.factionKeywords)
  const modelKeywords = unit.models.flatMap(({ name, keywords }) => (keywords?.length ? [{ models: [name], keywords }] : []))
  // Two squads of one kind share a name, which a sheet lists once.
  const related = (found: readonly UnitData[]) =>
    uniqueBy(
      found.map(({ name }) => ({ name, entryId: null, route: null })),
      ({ name }) => name,
    )
  return {
    id: unit.id,
    slug: '',
    referenceRoute: null,
    name: unit.name,
    points: null,
    keywords: [
      ...(unit.keywords ?? []).map((keyword) => (factionKeywords.has(keyword) ? `Faction: ${keyword}` : keyword)),
      ...new Set(modelKeywords.flatMap(({ keywords }) => keywords)),
    ],
    ...(modelKeywords.length ? { modelKeywords } : {}),
    profiles: [...lines, ...weaponProfiles(unit, glossary)],
    abilities: [
      ...(unit.coreAbilities ?? []).flatMap((typed): Datasheet['abilities'] => {
        // Named as `vsUnitSheet` names it, which prints a Damaged ability apart from the core ones.
        if (typed.ability === 'damaged')
          return [{ id: 'core-ability:damaged', name: `Damaged: 1-${typed.wounds} Wounds Remaining`, description: null, kind: 'datasheet' }]
        const name = !typed.models && coreAbilityName(typed)
        return name ? [{ id: `core-ability:${typed.ability}`, name, description: null, kind: 'core' }] : []
      }),
      ...(unit.abilities ?? []).flatMap((rule) =>
        rule.name
          ? [{ id: patrolRuleId(rule), name: rule.name, description: null, kind: 'datasheet' as const, vsDataId: patrolRuleId(rule) }]
          : [],
      ),
    ],
    composition: [],
    loadout: null,
    wargearOptions: [],
    baseSize: null,
    transport: null,
    costs: [],
    attachments: related(units.filter((other) => unit.leads?.includes(other.id))).map((led) => ({ kind: 'leader', ...led })),
    leaders: related(units.filter((other) => other.leads?.includes(unit.id))),
    supporters: [],
    keywordRules: [],
  }
}

/** A model's name without the wargear that tells it from others of its kind, as "Initiate with Pyreblaster" is an Initiate. */
const kindOf = (name: string) => name.split(/ with /i)[0]!

/** A kind written one way, as "Cadian Veteran Guardsmen" beside a Cadian Veteran Guardsman is one kind. */
const singular = (kind: string) => kind.toLowerCase().replace(/men$/, 'man').replace(/s$/, '')

/** The unit's stat lines, one for all its models that read alike, named for their kinds, or in full where a kind has two lines. */
function unitLines(unit: UnitData): Datasheet['profiles'] {
  const profiled = unit.models.flatMap((model) => (model.profile ? [{ ...model, profile: model.profile }] : []))
  const groups = [
    ...groupBy(profiled, ({ profile }) => JSON.stringify([vsUnitValues({ unit: unit.id, ...profile }), profile.invulnerableSave ?? null])),
  ].map(([, models]) => models)
  const kinds = groups.map((models) =>
    uniqueBy(
      models.map(({ name }) => kindOf(name)),
      singular,
    ),
  )
  const split = new Set(kinds.flat().map(singular)).size < kinds.flat().length
  return groups.map((models, at) => {
    const { profile } = models[0]!
    const saves = [profile.invulnerableSave ?? []].flat()
    const name = (split ? models.map((model) => model.name) : kinds[at]!).join(', ')
    const line = printedUnitLine(`${unit.id}/${at}`, { name, values: vsUnitValues({ unit: unit.id, ...profile }), saves }, baseText(models))
    return withLimitedSaves(line, saves)
  })
}

/** A model's base, or none where VS Data leaves it out. */
const baseOf = (profile: ModelData['profile']) => singleBaseSchema.safeParse(profile?.baseSize).data

/** The base these models stand on, or null where VS Data leaves one of theirs out. */
function baseText(models: readonly ModelData[]): string | null {
  const texts = models.map(({ profile }) => {
    const base = baseOf(profile)
    return base ? lineBaseText(base, undefined) : null
  })
  return texts.includes(null) ? null : [...new Set(texts)].join(' / ')
}

/** Each weapon's profiles with how many of it the unit has; an item with none, as a Medi-pack, prints no line. */
function weaponProfiles(unit: UnitData, glossary: readonly string[]): Datasheet['profiles'] {
  return (unit.weapons ?? []).flatMap((weapon, at) => {
    const count = unit.models.reduce(
      (total, model) => total + model.count * (model.wargear.find((item) => item.name === weapon.name)?.count ?? 0),
      0,
    )
    const phases = groupBy(weapon.profiles, ({ range }) => range === 'melee')
    return weapon.profiles.map(({ name, ...data }, step) => {
      const melee = data.range === 'melee'
      // A weapon used at range and in melee prints its own name in both; only several modes in one of them are told apart.
      const mode = name !== undefined && phases.get(melee)!.length > 1
      return {
        ...vsWeaponLineProfile({
          keys: [],
          melee,
          values: vsWeaponValues(data, glossary),
          id: `${unit.id}/${at}/${step}`,
          name: mode ? weaponModeName(weapon.name, name) : weapon.name,
          ...(data.onlyAgainst?.length ? { onlyAgainst: data.onlyAgainst } : {}),
          ...(data.keywordRules ? { keywordRecords: data.keywordRules } : {}),
        }),
        count,
      }
    })
  })
}
