import type { AbilityKind, Datasheet } from '../contracts/catalogue'
import type { RuleSummary } from '../contracts/rules'
import type { VsAttachment } from '../core/attach'
import { cachedIn } from '../core/collections'
import type { CombatCarrier } from '../core/combatLoadout'
import type { DatasheetRelationship } from '../core/datasheet'
import { type DatasheetSearchFields, dedupeWeapons } from '../core/datasheetSearch'
import { normalizedName } from '../core/name'
import { summaryBlocks, type SummaryInline } from '../core/summaryMarkdown'
import { vsAbilityId } from '../core/vsDataBuild'
import type { CoreAbility } from '../core/vsDataConstruction'
import { vsCarriedAbilities, vsHeldAbilities, type VsRosterUnit, vsUnitWargear } from '../core/vsDataRoster'
import type { LoadedCatalogue } from './catalogueIndex'
import { relationshipFor, relationshipsFor } from './catalogueRelationships'
import type { VsDataInvulnerableSave } from './vsData'
import { attachmentIndexFor } from './vsBookAttachments'
import { vsDefinitionsOf } from './vsDataBuild'
import { vsOnlyUnitOf, vsOnlyUnitsIn, vsUnitName } from './vsDataOffers'
import { unreadableKeyword, vsUnitOf, type VsProfilesIndex } from './vsDataProfiles'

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

/** The unit only VS Data defines that a book offers under a name, as an attachment record names its hosts. */
export function vsOnlyEntryNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const wanted = normalizedName(name)
  return vsOnlyUnitsIn(loaded, catalogueId).find(({ unit }) => normalizedName(vsUnitName(unit)) === wanted)?.entryId
}

/** Whether a record lets its unit join hosts by no name, by their keywords or who leads them, as an X-101 joins any unit a Tech-Priest leads. */
const joinsUnnamed = (record: VsAttachment) =>
  Boolean(record.joins?.some((join) => !join.targets?.length) || record.conditional?.some((entry) => !entry.targets?.length))

/**
 * The role a record joins its hosts in: its own, else support for one that joins a unit as a further member, outside the
 * Leader role, as an X-101 joins a unit a Tech-Priest leads; else leader.
 */
const roleOf = (record: VsAttachment) => record.kind ?? (record.joins ? 'support' : 'leader')

/**
 * The units only VS Data defines whose attachment records let them join a host of `name`, in any role, army or way
 * (`named`), as a Big Mek on Warbike joins Warbikers, which no catalogue datasheet relates. With `unnamed`, also those
 * whose records let them join hosts they don't name. The list's own check still judges each.
 */
export function vsOnlyJoiners(loaded: LoadedCatalogue, catalogueId: string, name: string, unnamed = false): DatasheetRelationship[] {
  const wanted = normalizedName(name)
  const records = attachmentIndexFor(loaded, catalogueId).attachments ?? {}
  return vsOnlyUnitsIn(loaded, catalogueId).flatMap(({ entryId, unit }) => {
    const record = records[entryId]
    if (!record || !(record.named.some((host) => normalizedName(host) === wanted) || (unnamed && joinsUnnamed(record)))) return []
    return [{ kind: roleOf(record), name: vsUnitName(unit), entryId, route: null }]
  })
}

/** The hosts a unit's attachment record names, each the catalogue's datasheet of that name or a unit only VS Data defines. */
function vsOnlyHosts(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatasheetRelationship[] {
  const record = attachmentIndexFor(loaded, catalogueId).attachments?.[entryId]
  return (record?.named ?? []).map((target) => {
    const related = relationshipFor(loaded, catalogueId, target, record ? roleOf(record) : 'leader')
    return related.entryId ? related : { ...related, entryId: vsOnlyEntryNamed(loaded, catalogueId, target) ?? null }
  })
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
  const lines = vsOnlyLines(loaded, catalogueId, entryId)
  if (!unit || !definitions || !picked || !lines) return null
  const unitName = vsUnitName(unit)
  // Who may join it: the catalogue's datasheets naming it as a host, and the units only VS Data defines that its records let.
  const related = relationshipsFor(loaded, catalogueId, entryId, unitName)
  const joiners = vsOnlyJoiners(loaded, catalogueId, unitName).filter((joiner) => joiner.entryId !== entryId)
  const relatedBy = (role: 'leader' | 'support', members: readonly { entryId: string; name: string }[]) => [
    ...members.map((member) => relationshipFor(loaded, catalogueId, member.name, undefined, member.entryId)),
    ...joiners.filter((joiner) => joiner.kind === role).map(({ kind: _kind, ...joiner }) => joiner),
  ]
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
    name: unitName,
    points: null,
    keywords: unit.data.keywords ?? [],
    profiles: lines.map((line) => {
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
    attachments: vsOnlyHosts(loaded, catalogueId, entryId),
    leaders: relatedBy('leader', related.leaders),
    supporters: relatedBy('support', related.supporters),
    keywordRules: [],
  }
}

const searchFields = new WeakMap<LoadedCatalogue, Map<string, DatasheetSearchFields | null>>()

/**
 * What search reads of a unit only VS Data defines, which no catalogue tree walks: its name and keywords; the abilities
 * its records link by name, its core abilities, its own, and those the wargear it can take brings; the weapons its typed
 * profiles print, by their wargear's name, and their keywords; and the wargear it can take (`vsUnitWargear`). Null for
 * any other pick.
 */
export function vsOnlySearchFields(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatasheetSearchFields | null {
  return cachedIn(searchFields, loaded, `${catalogueId}:${entryId}`, () => {
    const unit = vsOnlyUnitOf(loaded, catalogueId, entryId)
    if (!unit) return null
    const definitions = vsDefinitionsOf(loaded)
    const named = { name: vsUnitName(unit), keywords: unit.data.keywords }
    if (!definitions) return { ...named, abilities: [], weapons: [], weaponKeywords: [], wargear: [] }
    const names = loaded.vsRoster?.abilities?.names ?? {}
    const wargear = [...vsUnitWargear(definitions, unit.id)].flatMap((id) => definitions.get('wargear', id) ?? [])
    // An ability with no English name stays out, as its ID is no word a player searches by.
    const linked = [...(unit.data.abilities ?? []), ...wargear.flatMap((piece) => piece.data.rules ?? [])].flatMap((id) => names[id] ?? [])
    const core = (unit.data.coreAbilities ?? []).flatMap((typed) => coreName(typed) ?? [])
    const weapons = definitions.weaponProfilesOf(unit.id)
    return {
      ...named,
      abilities: [...new Set([...core, ...linked])],
      weapons: dedupeWeapons(
        weapons.map((weapon) => (weapon.data.wargear && definitions.get('wargear', weapon.data.wargear)?.name) || weapon.name),
      ),
      weaponKeywords: [
        ...new Set(
          weapons.flatMap((weapon) =>
            weapon.data.gaps?.some((gap) => gap.field === 'keywords')
              ? []
              : (weapon.data.keywords ?? []).filter((keyword) => !unreadableKeyword(keyword)),
          ),
        ),
      ],
      wargear: [...new Set(wargear.map((piece) => piece.name))],
    }
  })
}

/** A VS Data unit's stat lines, as the profiles index holds them. */
type UnitLines = VsProfilesIndex['lines'][string]['unit']

/** The stat lines a unit only VS Data defines fights on, as `vsOnlySheet` prints them; none for any other pick. */
export function vsOnlyLines(loaded: LoadedCatalogue, catalogueId: string, entryId: string): UnitLines | undefined {
  const unit = vsOnlyUnitOf(loaded, catalogueId, entryId)
  return unit && vsUnitOf(loaded.vsProfiles, catalogueId, entryId) === unit.id ? loaded.vsProfiles?.lines[unit.id]?.unit : undefined
}

/**
 * A VS-only unit's carriers, each standing on the stat line VS Data prints for its model (`vs:<line>`), as its sheet's
 * profiles are, so a unit of several lines counts and allocates each model by its own. In a unit of several lines each
 * also holds its line's name among its keywords, which a save only that line holds is limited to (`vsOnlySaves`). A
 * carrier already placed, or of a model no line names, stays as it is.
 */
export function vsOnlyCarriers(lines: UnitLines, carriers: CombatCarrier[]) {
  const lineOf = (model: string | undefined) =>
    lines.length === 1 && !lines[0]!.modelIds ? lines[0] : lines.find((line) => model !== undefined && line.modelIds?.includes(model))
  return carriers.map((carrier) => {
    const line = carrier.modelProfileIds || carrier.unitWide ? undefined : lineOf(carrier.model)
    if (!line) return carrier
    const keywords = lines.length > 1 ? { keywords: [...(carrier.keywords ?? []), line.name] } : {}
    return { ...carrier, modelProfileIds: [`vs:${line.id}`], ...keywords }
  })
}

/**
 * The invulnerable saves a VS-only unit's stat lines print, each on its line's profile, as VS Data's served units give a
 * datasheet's (`withSaves`), so one against only ranged or melee attacks, or under a condition, is a rule of its own,
 * which in a unit of several lines reaches the models of its line alone where the others don't hold it.
 */
export function vsOnlySaves(lines: UnitLines): VsDataInvulnerableSave[] {
  return lines.flatMap((line) =>
    line.saves.map((save, at) => ({
      profile: line.id,
      ...(lines.length > 1 ? { model: line.name } : {}),
      roll: save.roll,
      ...(save.against ? { against: save.against } : {}),
      ...(save.conditional ? { conditional: true as const } : {}),
      // A condition keeps its words, which name its rule and tell it from another of the line's, or else its own place.
      ...(save.conditional && save.summary ? { summary: conditionSummary(save.summary) } : {}),
      ...(save.conditional && !save.summary ? { condition: `${line.id}#${at}` } : {}),
    })),
  )
}

/** A condition's words, as VS Data's restricted Markdown writes them, as a summary of runs. */
function conditionSummary(markdown: string): RuleSummary {
  const runs = (inlines: SummaryInline[]) => inlines.map(({ text, bold }) => ({ text, ...(bold ? { bold } : {}) }))
  return {
    blocks: summaryBlocks(markdown).map((block) =>
      'paragraph' in block ? { paragraph: runs(block.paragraph) } : { list: block.list, items: block.items.map(runs) },
    ),
    questions: [],
  }
}
