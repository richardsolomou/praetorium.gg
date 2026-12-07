import type { AbilityKind, Datasheet } from '../contracts/catalogue'
import { vsAbilityId } from '../core/vsDataBuild'
import type { CoreAbility } from '../core/vsDataConstruction'
import { vsCarriedAbilities, vsHeldAbilities, type VsRosterUnit } from '../core/vsDataRoster'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDefinitionsOf } from './vsDataBuild'
import { vsOnlyUnitOf, vsUnitName } from './vsDataOffers'
import { vsUnitOf } from './vsDataProfiles'

/** The characteristics a VS Data stat line prints, by the names a datasheet's Unit profile gives them. */
const UNIT_NAMES = { movement: 'M', toughness: 'T', save: 'Sv', wounds: 'W', leadership: 'Ld', 'objective-control': 'OC' } as const

/** A core ability VS Data types for the whole unit, by the name a datasheet prints it under; none for one it prints otherwise. */
function coreName(core: CoreAbility): string | undefined {
  switch (core.ability) {
    case 'feel-no-pain':
      return `Feel No Pain ${core.threshold}+`
    case 'scouts':
      return `Scouts ${core.inches}"`
    case 'deadly-demise':
      return `Deadly Demise ${core.mortalWounds}`
    case 'lone-operative':
      return 'Lone Operative'
    case 'damaged':
      return undefined
    default:
      return core.ability
        .split('-')
        .map((word) => word[0]!.toUpperCase() + word.slice(1))
        .join(' ')
  }
}

/**
 * The datasheet a unit only VS Data defines fights from, which no catalogue tree prints: its name and keywords, a Unit
 * profile for each of its stat lines, and the abilities the pick holds by their VS Data records (`vsDataId`), its core
 * abilities by name. Its weapons and defence lines are VS Data's, which `vsFielding` reads by its `vs:` entry ID. Null
 * for any other pick, and for one whose unit VS Data prints no lines for.
 */
export function vsOnlySheet(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  picked: VsRosterUnit | undefined,
): Datasheet | null {
  const unit = vsOnlyUnitOf(loaded, catalogueId, entryId)
  const definitions = vsDefinitionsOf(loaded)
  const lines = unit && vsUnitOf(loaded.vsProfiles, catalogueId, entryId) === unit.id ? loaded.vsProfiles?.lines[unit.id] : undefined
  if (!unit || !definitions || !picked || !lines) return null
  const names = loaded.vsRoster?.abilities?.names ?? {}
  const carried = vsCarriedAbilities(definitions, picked)
  const ability = (id: string, kind: AbilityKind): Datasheet['abilities'][number] => ({
    id: vsAbilityId(id),
    name: names[id] ?? id,
    description: null,
    kind,
    vsDataId: id,
  })
  const held = [...vsHeldAbilities(definitions, picked)].filter((id) => id !== picked.enhancement)
  // A core ability a record of the unit's own also stands for, as a Ministorum Priest's Support, is read by that record.
  const recorded = new Set(held.map((id) => (names[id] ?? id).toLowerCase()))
  const core = (unit.data.coreAbilities ?? []).flatMap((typed): Datasheet['abilities'] => {
    const name = !typed.models && coreName(typed)
    return name && !recorded.has(name.toLowerCase()) ? [{ id: `core-ability:${typed.ability}`, name, description: null, kind: 'core' }] : []
  })
  return {
    id: entryId,
    slug: '',
    referenceRoute: null,
    name: vsUnitName(unit),
    points: null,
    keywords: unit.data.keywords ?? [],
    profiles: lines.unit.map((line) => {
      // A save that holds against every attack, as `vsDefenderLines` reads one.
      const save = Math.min(...line.saves.flatMap((each) => (each.against || each.conditional ? [] : [each.roll])))
      return {
        id: `vs:${line.id}`,
        name: line.name,
        type: 'Unit',
        values: [
          ...Object.entries(UNIT_NAMES).flatMap(([kind, name]) => {
            const value = line.values[kind as keyof typeof UNIT_NAMES]
            return value === undefined ? [] : [{ name, value }]
          }),
          ...(Number.isFinite(save) ? [{ name: 'InSv', value: `${save}+` }] : []),
        ],
      }
    }),
    abilities: [...core, ...held.map((id) => ability(id, carried.has(id) ? 'wargear' : 'datasheet'))],
    ...(picked.enhancement ? { enhancements: [ability(picked.enhancement, 'upgrade')] } : {}),
    composition: [],
    loadout: null,
    wargearOptions: [],
    baseSize: null,
    transport: null,
    costs: [],
    attachments: [],
    leaders: [],
    supporters: [],
    keywordRules: [],
  }
}
