import { patrolRuleId, type PatrolUnit } from '../core/combatPatrol'
import { groupBy, uniqueBy } from '../core/collections'
import { coreAbilityName } from '../core/coreAbilityName'
import type { Datasheet } from '../core/datasheet'
import type { VsRecordFacts } from '../core/textFacts'
import type { CombatPatrolData } from '../core/vsDataConstruction'
import { singleBaseSchema } from './vsData'
import { lineBaseText } from './vsDataBaseSizes'
import { vsUnitValues, vsWeaponValues, weaponModeName } from './vsDataProfiles'
import { vsWeaponLineProfile } from './vsCarrierProfiles'
import { printedUnitLine, withLimitedSaves } from './vsOnlySheet'

type UnitData = CombatPatrolData['units'][number]
type ModelData = UnitData['models'][number]

/**
 * A patrol's units are no `unit` records, so nothing else holds their lines; weapon keywords are
 * spelled as `glossary` names them.
 */
export function patrolUnitsOf(units: CombatPatrolData['units'], glossary: readonly string[], facts?: VsRecordFacts): PatrolUnit[] {
  return units.map((unit) => {
    const sheet = patrolSheet(unit, units, glossary, facts)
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

/** None from a release that records no stat line for the unit. */
function patrolSheet(
  unit: UnitData,
  units: readonly UnitData[],
  glossary: readonly string[],
  facts: VsRecordFacts | undefined,
): Datasheet | undefined {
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
    profiles: [...lines, ...weaponProfiles(unit, glossary, facts)],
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

/** "Initiate with Pyreblaster" is an Initiate. */
const kindOf = (name: string) => name.split(/ with /i)[0]!

/** "Cadian Veteran Guardsmen" and "Cadian Veteran Guardsman" are one kind. */
const singular = (kind: string) => kind.toLowerCase().replace(/men$/, 'man').replace(/s$/, '')

/**
 * One line for all models that read alike, named for their kinds, or in full where a kind has two
 * lines.
 */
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

const baseOf = (profile: ModelData['profile']) => singleBaseSchema.safeParse(profile?.baseSize).data

/** Null where VS Data leaves one of theirs out. */
function baseText(models: readonly ModelData[]): string | null {
  const texts = models.map(({ profile }) => {
    const base = baseOf(profile)
    return base ? lineBaseText(base, undefined) : null
  })
  return texts.includes(null) ? null : [...new Set(texts)].join(' / ')
}

/** An item with no profile, as a Medi-pack, prints no line. */
function weaponProfiles(unit: UnitData, glossary: readonly string[], facts: VsRecordFacts | undefined): Datasheet['profiles'] {
  return (unit.weapons ?? []).flatMap((weapon, at) => {
    const count = unit.models.reduce(
      (total, model) => total + model.count * (model.wargear.find((item) => item.name === weapon.name)?.count ?? 0),
      0,
    )
    const phases = groupBy(weapon.profiles, ({ range }) => range === 'melee')
    return weapon.profiles.map(({ name, ...data }, step) => {
      const melee = data.range === 'melee'
      // A weapon used at range and in melee prints its own name in both; only several modes in one
      // of them are told apart.
      const mode = name !== undefined && phases.get(melee)!.length > 1
      return {
        ...vsWeaponLineProfile(
          {
            keys: [],
            melee,
            values: vsWeaponValues(data, glossary),
            id: `${unit.id}/${at}/${step}`,
            name: mode ? weaponModeName(weapon.name, name) : weapon.name,
            ...(data.onlyAgainst?.length ? { onlyAgainst: data.onlyAgainst } : {}),
            ...(data.mechanics ? { mechanics: data.mechanics } : {}),
            ...(data.keywordRules ? { keywordRecords: data.keywordRules } : {}),
          },
          facts,
        ),
        count,
      }
    })
  })
}
