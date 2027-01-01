import type { AbilityKind, Datasheet } from '../contracts/catalogue'
import type { RuleSummary } from '../contracts/rules'
import type { Attachment, AttachmentIndex, VsAttachment } from '../core/attach'
import { cachedIn, remember, uniqueBy } from '../core/collections'
import { heldWeaponAbilities } from '../core/weaponModes'
import type { CombatCarrier } from '../core/combatLoadout'
import type { DatasheetRelationship } from '../core/datasheet'
import { type DatasheetSearchFields, dedupeWeapons } from '../core/datasheetSearch'
import { invulnerableSaveOf, profileBaseSize, withInvulnerableColumn } from '../core/datasheetStructure'
import { unitNameKey } from '../core/name'
import { summaryBlocks, type SummaryInline } from '../core/summaryMarkdown'
import { loadoutSheet } from '../core/combatLoadouts'
import { vsAbilityId, vsHeldCopies, type VsBuiltUnit } from '../core/vsDataBuild'
import { vsDataReleaseAtLeast, type Definition, type InvulnerableSave, type VsDataDefinitions } from '../core/vsDataConstruction'
import { vsCarriedAbilities, vsHeldAbilities, vsOfferedAbilities, type VsRosterUnit, vsUnitWargear } from '../core/vsDataRoster'
import { ownReferenceRoute, type LoadedCatalogue } from './catalogueIndex'
import { type VsDataInvulnerableSave, vsDataBaseSizeSchema } from './vsData'
import { baseSizeOf, lineBaseText } from './vsDataBaseSizes'
import { attachmentIndexFor } from './vsBookAttachments'
import { fieldedWeaponModes, vsSplitLineOf, vsWeaponLines } from './vsCarrierProfiles'
import { savedVersionOf, vsDefinitionsOf } from './vsDataBuild'
import { vsArmyOf } from './vsDataPicks'
import { actingArmyRules, vsOnlyUnitOf, vsOnlyUnitsIn, vsUnitName } from './vsDataOffers'
import { VS_ONLY_ENTRY } from './vsDataPoints'
import { vsRecordFactsOf, vsRosterDefinitions } from './vsDataLegality'
import { unitColumns, unreadableKeyword, vsProfilesIndex, vsUnitOf, type VsProfilesIndex } from './vsDataProfiles'
import { coreAbilityName as coreName, isPlainCore } from '../core/coreAbilityName'
import type { CustomUnit } from '../core/customUnits'
import { customSaveLines, withCustomLines } from './customLines'
import { linkedCoreRecords, typedCoreRecord } from './removedAbilities'

export function vsOnlyEntryNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const wanted = unitNameKey(name)
  return vsOnlyUnitsIn(loaded, catalogueId).find(({ unit }) => unitNameKey(vsUnitName(unit)) === wanted)?.entryId
}

/** By their keywords or who leads them, as an X-101 joins any unit a Tech-Priest leads. */
const joinsUnnamed = (record: VsAttachment) =>
  Boolean(record.joins?.some((join) => !join.targets?.length) || record.conditional?.some((entry) => !entry.targets?.length))

/**
 * A record with `joins` adds a further member outside the Leader role, as an X-101, so it supports.
 */
const roleOf = (record: VsAttachment) => record.kind ?? (record.joins ? 'support' : 'leader')

/**
 * Matches in any role, army or way (`named`), and with `unnamed` those joining hosts they don't
 * name; the list's own check still judges each.
 */
export function vsOnlyJoiners(loaded: LoadedCatalogue, catalogueId: string, name: string, unnamed = false): DatasheetRelationship[] {
  // Kept with the book's own index, which a book no army data holds gets anew each time
  // (`attachmentIndexFor`).
  const index = attachmentIndexFor(loaded, catalogueId)
  return cachedIn(joiners, index, `${catalogueId}:${unnamed}:${name}`, () => joinersOf(loaded, index, catalogueId, name, unnamed))
}
const joiners = new WeakMap<AttachmentIndex, Map<string, DatasheetRelationship[]>>()

function joinersOf(
  loaded: LoadedCatalogue,
  index: AttachmentIndex,
  catalogueId: string,
  name: string,
  unnamed: boolean,
): DatasheetRelationship[] {
  const wanted = unitNameKey(name)
  const records = index.attachments ?? {}
  return vsOnlyUnitsIn(loaded, catalogueId).flatMap(({ entryId, unit }) => {
    const record = records[entryId]
    if (!record) return []
    // Once in each role, as Cato Sicarius both leads and supports Victrix Honour Guard.
    const hosts = record.named.filter((host) => unitNameKey(host) === wanted)
    const roles = hosts.length
      ? [...new Set(hosts.flatMap((host) => rolesWith(record, host)))]
      : unnamed && joinsUnnamed(record)
        ? [roleOf(record)]
        : []
    if (!roles.length) return []
    const route = vsOnlyRoute(loaded, catalogueId, entryId, unit)
    return roles.map((kind) => ({ kind, name: vsUnitName(unit), entryId, route }))
  })
}

/**
 * In the book of its own faction, as a Captain in Terminator Armour a Dark Angels list takes prints
 * in Space Marines'.
 */
function vsOnlyRoute(loaded: LoadedCatalogue, catalogueId: string, entryId: string, unit: Definition<'unit'>) {
  const ownFaction = (id: string) => vsArmyOf(loaded, id) === unit.data.faction
  const book = ownFaction(catalogueId) ? catalogueId : loaded.factions.find((faction) => ownFaction(faction.id))?.id
  return book ? ownReferenceRoute(loaded, book, entryId) : null
}

/**
 * The record's own role where it names the host outright or no entry does, and the role of each
 * entry naming it, so a host named both ways takes both.
 */
function rolesWith(record: VsAttachment, target: string): Attachment['kind'][] {
  const roles = new Set((record.conditional ?? []).flatMap((entry) => (entry.targets?.includes(target) ? [entry.kind] : [])))
  return [...new Set([...(record.targets.includes(target) || !roles.size ? [roleOf(record)] : []), ...roles])]
}

/**
 * In each role the record gives, some for certain armies alone, as a Master of Executions supports
 * Chosen outside Pactbound Zealots; hosts joined by keywords are named by them.
 */
function vsOnlyHosts(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatasheetRelationship[] {
  const record = attachmentIndexFor(loaded, catalogueId).attachments?.[entryId]
  if (!record) return []
  const host = (target: string, kind: Attachment['kind']) => ({
    kind,
    name: target,
    entryId: vsOnlyEntryNamed(loaded, catalogueId, target) ?? null,
    route: null,
  })
  const conditional = record.conditional ?? []
  const titled = (keyword: string) =>
    keyword
      .split(' ')
      .map((word) => word[0]!.toUpperCase() + word.slice(1).toLowerCase())
      .join(' ')
  // VS Data names the units holding the keywords too, which print among the named hosts.
  const byKeywords = conditional.flatMap((entry) =>
    entry.keywords?.length && !entry.excludedKeywords?.length && !entry.shared
      ? [host(`${entry.keywords.map(titled).join(' ')} units`, entry.kind)]
      : [],
  )
  return uniqueBy(
    [...record.named.flatMap((target) => rolesWith(record, target).map((kind) => host(target, kind))), ...byKeywords],
    (related) => `${related.kind}:${unitNameKey(related.name)}`,
  )
}

function vsLeadsBeside(loaded: LoadedCatalogue, catalogueId: string, entryId: string): Pick<Datasheet, 'leadsBeside'> {
  const beside = attachmentIndexFor(loaded, catalogueId).attachments?.[entryId]?.besideAnother ?? []
  return beside.length
    ? {
        leadsBeside: beside.map(({ targets, besideNames = [], besideKeywords = [] }) => ({
          hosts: targets,
          ...(besideNames.length || besideKeywords.length ? { beside: [...besideNames, ...besideKeywords] } : {}),
        })),
      }
    : {}
}

/**
 * Null for a pick with no VS build, or whose unit VS Data prints no lines for; its weapons and
 * defence lines are read by `vsFielding`.
 */
export function vsOnlySheet(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  picked: VsRosterUnit | undefined,
  custom?: CustomUnit,
): Datasheet | null {
  const unit = vsPickUnitOf(loaded, catalogueId, entryId, picked?.unit)
  const lines = vsOnlyLines(loaded, catalogueId, entryId, picked?.unit, custom)
  return unit && picked && lines
    ? withCustomSaves(vsUnitSheet(loaded, catalogueId, entryId, unit, picked, lines, false), custom, lines)
    : null
}

function withCustomSaves(sheet: Datasheet | null, custom: CustomUnit | undefined, lines: UnitLines): Datasheet | null {
  const customSaves = customSaveLines(custom, lines)
  return sheet && customSaves.length ? { ...sheet, customSaves } : sheet
}

/**
 * Only those acting in the book's list, so not an Armiger's Code Chivalric in an Adepta Sororitas
 * list; both its sheet and its CP gains (`pickCpGains`) read these.
 */
export function vsOnlyArmyRules(loaded: LoadedCatalogue, catalogueId: string, unit: Definition<'unit'>, held: readonly string[]) {
  const unitRules = loaded.vsRoster?.abilities?.unitRules?.[unit.id] ?? []
  return actingArmyRules(loaded, catalogueId, unit.data.armyRules ?? [], [...held, ...unitRules])
}

/** Null where VS Data holds no definitions. */
export function vsReferenceUnitSheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string, unit: Definition<'unit'>) {
  const lines = vsOnlyLines(loaded, catalogueId, entryId, unit.id) ?? []
  return vsUnitSheet(loaded, catalogueId, entryId, unit, { unit: unit.id }, lines, true)
}

/** Catalogue snapshots from before Damaged slots linked their own records. */
function legacyDamagedRecord(
  loaded: LoadedCatalogue,
  held: string[],
  unit: string,
  wounds: number,
  names: Readonly<Record<string, string>>,
) {
  const own = held.find((id) => id === `${unit}.damaged`)
  if (own) return own
  const damageRecords = held.filter((id) =>
    vsRecordFactsOf(loaded, `ability:${id}`)?.combat?.leaves.some((leaf) =>
      [...(leaf.compiled?.choices ?? []), ...(leaf.shown?.choices ?? [])].some(
        ({ woundsRemaining, effects }) =>
          woundsRemaining?.only &&
          woundsRemaining.min === 1 &&
          woundsRemaining.max === wounds &&
          effects.some((effect) => effect.role === 'attacker' && effect.options?.hitModifier === -1),
      ),
    ),
  )
  return damageRecords.length === 1 ? damageRecords[0] : held.find((id) => id.endsWith('.damaged') || /^damaged\b/i.test(names[id] ?? id))
}

/**
 * With `offered`, every ability the wargear it is offered brings, rather than the pick's; `lines`
 * may be none.
 */
function vsUnitSheet(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  unit: Definition<'unit'>,
  picked: VsRosterUnit,
  lines: UnitLines,
  offered: boolean,
): Datasheet | null {
  const definitions = vsDefinitionsOf(loaded)
  if (!definitions) return null
  const unitName = vsUnitName(unit)
  const joining = vsOnlyJoiners(loaded, catalogueId, unitName).filter((joiner) => joiner.entryId !== entryId)
  const relatedBy = (role: 'leader' | 'support') =>
    joining.filter((joiner) => joiner.kind === role).map(({ kind: _kind, ...joiner }) => joiner)
  const names = loaded.vsRoster?.abilities?.names ?? {}
  const offers = loaded.vsRoster?.abilities?.offers ?? {}
  const carried = offered ? vsOfferedAbilities(definitions, unit.id) : vsCarriedAbilities(definitions, picked)
  const slot = unit.data.coreAbilities?.find((typed) => typed.ability === 'damaged')
  const wounds = slot?.wounds
  const damaged = wounds === undefined ? undefined : `Damaged: 1-${wounds} Wounds Remaining`
  const isDamaged = (id: string) => id === damageRecord
  const nameOf = (id: string) => (damaged && isDamaged(id) ? damaged : (names[id] ?? id))
  type CoreSlot = { core: NonNullable<Datasheet['abilities'][number]['core']>; name: string }
  const ability = (id: string, kind: AbilityKind, typed?: CoreSlot, index?: number): Datasheet['abilities'][number] => {
    return {
      id: vsAbilityId(index === undefined ? id : `${id}:slot:${index}`),
      name: typed?.name ?? nameOf(id),
      description: null,
      kind,
      vsDataId: id,
      ...(typed ? { core: typed.core } : {}),
      ...(typed?.core.models
        ? { models: typed.core.models.map((model) => definitions.get('model', model)?.name ?? model).join(', ') }
        : {}),
      ...(offers[id] ? { offers: [...offers[id]] } : {}),
    }
  }
  const damageLink = slot?.record
  const recordLinks = vsDataReleaseAtLeast(definitions.release, 19)
  // VS Data types the number on the transport profile. That row stands for the core record.
  const transport = definitions.get('transport-profile', unit.id)?.data
  const firingDeck = transport?.firingDeck
  const capacityId = transport?.capacityAbility
  const capacityFacts = capacityId ? vsRecordFactsOf(loaded, `ability:${capacityId}`) : undefined
  // Splitting a unit is settled while declaring formations, where the battle setup offers it.
  const {
    references: _capacityReferences,
    noCombat: _capacityNoCombat,
    splitsUnit: _capacitySplit,
    combat: capacityCombat,
    ...capacityEffects
  } = capacityFacts ?? {}
  const capacityAbility = capacityId
    ? {
        id: capacityId,
        only: !capacityCombat && Object.values(capacityEffects).every((value) => value === undefined),
      }
    : undefined
  const held = [
    ...new Set([
      ...vsHeldAbilities(definitions, picked),
      ...(offered ? carried : []),
      ...(damageLink?.kind === 'ability' ? [damageLink.id] : []),
      ...linkedCoreRecords(unit.data.coreAbilities, names),
    ]),
  ].filter((id) => id !== picked.enhancement && !(recordLinks && firingDeck && id === 'core.firing-deck'))
  const damageRecord =
    damageLink?.kind === 'ability'
      ? damageLink.id
      : !damageLink && wounds !== undefined && !vsDataReleaseAtLeast(definitions.release, 17)
        ? legacyDamagedRecord(loaded, held, unit.id, wounds, names)
        : undefined
  // A core ability a record of the unit's own also stands for, as a Ministorum Priest's Support, is
  // read by that record (`heldKind`).
  const recorded = new Set(held.map((id) => (names[id] ?? id).toLowerCase()))
  const legacyCoreNames = new Set<string>()
  const heldCore = new Map<string, CoreSlot[]>()
  const core = (unit.data.coreAbilities ?? []).flatMap((typed): Datasheet['abilities'] => {
    const linked = typed.record?.kind === 'ability' && held.includes(typed.record.id) ? typed.record.id : undefined
    const name = (!typed.models || linked) && coreName(typed)
    if (!name) return []
    if (!recordLinks) legacyCoreNames.add(name.toLowerCase())
    const canonical = `core.${typed.ability}`
    const record = linked ?? (recordLinks ? typedCoreRecord(typed, held, loaded.vsRoster?.facts) : held.find((id) => id === canonical))
    if (record) {
      const slots = heldCore.get(record) ?? []
      slots.push({ core: typed, name: record === canonical || (linked && !isPlainCore(typed.ability)) ? name : nameOf(record) })
      heldCore.set(record, slots)
      return []
    }
    if (!recordLinks && recorded.has(name.toLowerCase())) return []
    // The typed ability goes with its row, so combat reads its values rather than the name (`feelNoPainRoll`).
    return [{ id: `core-ability:${typed.ability}`, name, description: null, kind: 'core', core: typed }]
  })
  // A record standing for a core ability the unit types prints among those, since one printed with
  // the unit's own would be left out beside the attachments that name the units it joins.
  const heldKind = (id: string): AbilityKind =>
    heldCore.get(id)?.some(({ core: typed }) => typed.record?.id === id)
      ? 'core'
      : carried.has(id)
        ? 'wargear'
        : heldCore.has(id) || legacyCoreNames.has(nameOf(id).toLowerCase())
          ? 'core'
          : 'datasheet'
  // These print among its faction abilities, or its core ones where one is a core ability, as
  // Super-heavy Walker; the unit's own typing or record wins, so one typed for some models doesn't
  // become the whole unit's.
  const unitRules = loaded.vsRoster?.abilities?.unitRules?.[unit.id] ?? []
  const shared = unitRules.flatMap((id): Datasheet['abilities'] => {
    if (held.includes(id)) return []
    const rule = id.startsWith('shared.') ? id.slice('shared.'.length) : ''
    if (!isPlainCore(rule)) return [ability(id, 'faction')]
    const name = coreName({ ability: rule })!
    const typed = unit.data.coreAbilities?.some((each) => each.ability === rule)
    return typed || (!recordLinks && recorded.has(name.toLowerCase()))
      ? []
      : [{ id: `core-ability:${rule}`, name, description: null, kind: 'core' }]
  })
  const armyRules = vsOnlyArmyRules(loaded, catalogueId, unit, held).map((id) => ability(id, 'faction'))
  // VS Data types Firing Deck on the transport profile rather than among the core abilities.
  if (firingDeck && (recordLinks || !recorded.has(`firing deck ${firingDeck}`))) {
    core.push({ id: 'core-ability:firing-deck', name: `Firing Deck ${firingDeck}`, description: null, kind: 'core' })
  }
  const factionKeywords = new Set(unit.data.factionKeywords)
  const profiles = lines.map((line) => vsUnitLineProfile(definitions, line))
  const printed = [
    ...core,
    ...shared,
    ...armyRules,
    ...held.flatMap((id) => {
      const slots = heldCore.get(id)
      const kind = heldKind(id)
      return slots ? slots.map((typed, index) => ability(id, kind, typed, slots.length > 1 ? index : undefined)) : [ability(id, kind)]
    }),
    // A Damaged VS Data types with no record of the unit's own to read it by.
    ...(damaged && !held.some(isDamaged)
      ? [
          {
            id: 'core-ability:damaged',
            name: damaged,
            description: null,
            kind: 'datasheet' as const,
            ...(damageLink?.kind === 'core-ability' ? { core: slot } : {}),
          },
        ]
      : []),
  ]
  // Those its player took away (`removedAbilityIds`) are only named, beside its own.
  const removed = new Set(picked.without)
  const isRemoved = (each: Datasheet['abilities'][number]) => removed.has(each.vsDataId ?? each.id)
  return {
    id: entryId,
    slug: '',
    referenceRoute: null,
    name: unitName,
    points: null,
    vsUnitId: unit.id,
    keywords: (unit.data.keywords ?? []).map((keyword) => (factionKeywords.has(keyword) ? `Faction: ${keyword}` : keyword)),
    profiles,
    abilities: removed.size ? printed.filter((each) => !isRemoved(each)) : printed,
    ...(removed.size
      ? {
          removedAbilities: printed.flatMap((each, at) => (isRemoved(each) ? [{ ability: each, after: printed[at - 1]?.id ?? null }] : [])),
        }
      : {}),
    ...(picked.enhancement ? { enhancements: [ability(picked.enhancement, 'upgrade')] } : {}),
    composition: [],
    loadout: null,
    wargearOptions: [],
    // The base the release keys to the entry, only where the entry stands for this unit rather than
    // aliasing another; else its stat lines'.
    baseSize:
      (vsUnitOf(loaded.vsProfiles, catalogueId, entryId) === unit.id ? baseSizeOf(loaded, entryId) : null) ?? profileBaseSize(profiles),
    transport: null,
    ...(capacityAbility ? { capacityAbility } : {}),
    costs: [],
    attachments: vsOnlyHosts(loaded, catalogueId, entryId),
    ...vsLeadsBeside(loaded, catalogueId, entryId),
    leaders: relatedBy('leader'),
    supporters: relatedBy('support'),
    keywordRules: [],
  }
}

export function vsUnitLineProfile(definitions: VsDataDefinitions, line: UnitLines[number]): Datasheet['profiles'][number] {
  const base = vsDataBaseSizeSchema.safeParse(definitions.get('unit-profile', line.id)?.data.baseSize)
  return printedUnitLine(`vs:${line.id}`, line, base.success ? lineBaseText(base.data, line.modelIds) : null)
}

export function printedUnitLine(
  id: string,
  line: Pick<UnitLines[number], 'name' | 'values' | 'saves'>,
  baseText: string | null,
): Datasheet['profiles'][number] {
  // A save that holds against every attack, as `vsDefenderLines` reads one.
  const save = Math.min(...line.saves.flatMap((each) => (each.against || each.conditional ? [] : [each.roll])))
  return {
    id,
    name: line.name,
    type: 'Unit',
    values: [...unitColumns(line.values, save), ...(baseText ? [{ name: 'Base', value: baseText }] : [])],
  }
}

/**
 * "5+ (Ranged)" or "4+*", only where the profile holds no save against every attack; the page shows
 * VS Data's typed saves instead, but the API and agents read this column.
 */
export function withLimitedSaves(
  profile: Datasheet['profiles'][number],
  saves: readonly InvulnerableSave[],
): Datasheet['profiles'][number] {
  if (!saves.length || invulnerableSaveOf(profile.values)) return profile
  const value = saves
    .map(
      (save) => `${save.roll}+${save.conditional ? '*' : ''}${save.against ? ` (${save.against === 'ranged' ? 'Ranged' : 'Melee'})` : ''}`,
    )
    .join(' / ')
  return { ...profile, values: withInvulnerableColumn(profile.values, { name: 'InSv', value }) }
}

const searchFields = new WeakMap<LoadedCatalogue, Map<string, DatasheetSearchFields | null>>()

/**
 * A unit only VS Data defines has no catalogue tree for search to walk; null for any other pick.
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

type UnitLines = VsProfilesIndex['lines'][string]['unit']

/** Its saved rules version's where it is kept there, else the list's. */
export const vsReleaseOf = (loaded: LoadedCatalogue, vs: Pick<VsBuiltUnit, 'rulesVersion'>) =>
  (vs.rulesVersion && savedVersionOf(loaded, vs.rulesVersion)) || loaded

const recordedLines = new WeakMap<object, VsProfilesIndex>()

/**
 * The host builds an index for the base release alone, so another release's lines are read from its
 * records, with weapon keywords spelled by the list's glossary.
 */
function vsLinesOf(loaded: LoadedCatalogue, release: LoadedCatalogue): VsProfilesIndex | undefined {
  const { vsRoster } = release
  if ((release === loaded && loaded.vsProfiles) || !vsRoster) return loaded.vsProfiles
  return remember(recordedLines, vsRoster, () =>
    vsProfilesIndex(vsRosterDefinitions(vsRoster), {}, null, loaded.keywords ?? [], () => undefined),
  )
}

/**
 * For a pick no catalogue tree stands for, read in the release that built it: `selected` counts the
 * weapons its carriers hold, and `available` holds every weapon and ability it is offered.
 */
export function vsOnlyLoadout(loaded: LoadedCatalogue, catalogueId: string, entryId: string, vs: VsBuiltUnit, custom?: CustomUnit) {
  const release = vsReleaseOf(loaded, vs)
  const unit = vsDefinitionsOf(release)?.get('unit', vs.unit.unit)
  if (!unit) return null
  const vsEntry = `${VS_ONLY_ENTRY}${unit.id}`
  const index = withCustomLines(vsLinesOf(loaded, release), custom)
  const lines = vsUnitOf(index, catalogueId, vsEntry) ? index?.lines[unit.id]?.unit : undefined
  const selected = withCustomSaves(vsUnitSheet(release, catalogueId, entryId, unit, vs.unit, lines ?? [], false), custom, lines ?? [])
  const available = withCustomSaves(vsUnitSheet(release, catalogueId, entryId, unit, vs.unit, lines ?? [], true), custom, lines ?? [])
  if (!selected || !available) return null
  const held = vsWeaponLines(index, catalogueId, vsEntry, vs.carriers, release.vsRoster?.facts)
  const weapons = held?.weapons ?? []
  const abilities = heldWeaponAbilities(selected.abilities)
  const carriers = fieldedWeaponModes(weapons, held?.carriers ?? vs.carriers, abilities)
  return {
    carriers: lines?.length ? vsOnlyCarriers(lines, carriers) : carriers,
    selected: loadoutSheet(selected, weapons, carriers),
    available: { ...available, profiles: [...available.profiles, ...weapons] },
  }
}

const vsPickUnitOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string, vsUnit: string | undefined) =>
  vsOnlyUnitOf(loaded, catalogueId, entryId) ?? (vsUnit ? vsDefinitionsOf(loaded)?.get('unit', vsUnit) : undefined)

/**
 * A build's unit stands whatever the index joins its entry to, since the pick is priced and armed
 * as it, as a Legends datasheet's catalogue picks keep to the printed datasheet
 * (`battleFromDatasheet`).
 */
export function vsOnlyLines(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  vsUnit?: string,
  custom?: CustomUnit,
): UnitLines | undefined {
  const unit = vsPickUnitOf(loaded, catalogueId, entryId, vsUnit)
  const index = withCustomLines(loaded.vsProfiles, custom)
  return unit && (unit.id === vsUnit || vsUnitOf(index, catalogueId, entryId) === unit.id) ? index?.lines[unit.id]?.unit : undefined
}

/** A carrier stands on the line its model record names. */
export function vsOnlyCarriers(lines: UnitLines, carriers: CombatCarrier[], profiles: readonly Datasheet['profiles'][number][] = []) {
  const lineOf = (model: string | undefined) =>
    lines.length === 1 && !lines[0]!.modelIds ? lines[0] : lines.find((line) => model !== undefined && line.modelIds?.includes(model))
  const printed = new Set(profiles.map((profile) => profile.id))
  return carriers.map((carrier) => {
    const line = carrier.modelProfileIds || carrier.unitWide ? undefined : lineOf(carrier.model)
    if (!line) return carrier
    const keywords = lines.length > 1 ? { keywords: [...(carrier.keywords ?? []), line.name] } : {}
    // A bearer stands on the line printed for as many of the piece as it carries
    // (`withVsShownCharacteristics`), and one bearing none on the line itself, else on the first
    // split from it.
    const held = Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) =>
      count > 0 ? [vsHeldCopies(ability, carrier.copies?.[ability])] : [],
    )
    const own = `vs:${line.id}`
    const bearing = printed.size ? vsSplitLineOf(own, held, [...printed], printed.has(own) ? own : undefined) : undefined
    return { ...carrier, modelProfileIds: [bearing ?? own], ...keywords }
  })
}

/**
 * A save against only some attacks, or under a condition, is a rule of its own, which reaches the
 * models of its line alone where the others don't hold it.
 */
export function vsOnlySaves(lines: UnitLines): VsDataInvulnerableSave[] {
  return lines.flatMap((line) =>
    line.saves.map((save, at) => ({
      profile: line.id,
      ...(lines.length > 1 ? { model: line.name } : {}),
      roll: save.roll,
      ...(save.against ? { against: save.against } : {}),
      ...(save.conditional ? { conditional: true as const } : {}),
      ...(save.conditional ? { condition: line.saves.length > 1 ? `${line.id}#${at}` : line.id } : {}),
      ...(save.conditional && save.summary ? { summary: conditionSummary(save.summary) } : {}),
    })),
  )
}

function conditionSummary(markdown: string): RuleSummary {
  const runs = (inlines: SummaryInline[]) => inlines.map(({ text, bold }) => ({ text, ...(bold ? { bold } : {}) }))
  return {
    blocks: summaryBlocks(markdown).map((block) =>
      'paragraph' in block ? { paragraph: runs(block.paragraph) } : { list: block.list, items: block.items.map(runs) },
    ),
    questions: [],
  }
}
