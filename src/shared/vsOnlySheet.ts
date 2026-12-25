import type { AbilityKind, Datasheet } from '../contracts/catalogue'
import type { RuleSummary } from '../contracts/rules'
import type { Attachment, AttachmentIndex, VsAttachment } from '../core/attach'
import { cachedIn, remember, uniqueBy } from '../core/collections'
import type { CombatCarrier } from '../core/combatLoadout'
import type { DatasheetRelationship } from '../core/datasheet'
import { type DatasheetSearchFields, dedupeWeapons } from '../core/datasheetSearch'
import { invulnerableSaveOf, profileBaseSize, withInvulnerableColumn } from '../core/datasheetStructure'
import { unitNameKey } from '../core/name'
import { summaryBlocks, type SummaryInline } from '../core/summaryMarkdown'
import { loadoutSheet } from '../core/combatLoadouts'
import { vsAbilityId, vsHeldCopies, type VsBuiltUnit } from '../core/vsDataBuild'
import type { Definition, InvulnerableSave, VsDataDefinitions } from '../core/vsDataConstruction'
import { vsCarriedAbilities, vsHeldAbilities, vsOfferedAbilities, type VsRosterUnit, vsUnitWargear } from '../core/vsDataRoster'
import { ownReferenceRoute, type LoadedCatalogue } from './catalogueIndex'
import { type VsDataInvulnerableSave, vsDataBaseSizeSchema } from './vsData'
import { baseSizeOf, lineBaseText } from './vsDataBaseSizes'
import { attachmentIndexFor } from './vsBookAttachments'
import { vsSplitLineOf, vsWeaponLines } from './vsCarrierProfiles'
import { savedVersionOf, vsDefinitionsOf } from './vsDataBuild'
import { vsArmyOf } from './vsDataPicks'
import { actingArmyRules, vsOnlyUnitOf, vsOnlyUnitsIn, vsUnitName } from './vsDataOffers'
import { VS_ONLY_ENTRY } from './vsDataPoints'
import { vsRosterDefinitions } from './vsDataLegality'
import { unreadableKeyword, vsProfilesIndex, vsUnitOf, type VsProfilesIndex } from './vsDataProfiles'
import { coreAbilityName as coreName, isPlainCore } from '../core/coreAbilityName'
import type { CustomUnit } from '../core/customUnits'
import { customSaveLines, withCustomLines } from './customLines'

/**
 * The characteristics a VS Data stat line prints, by the names a datasheet's Unit profile gives them, so a VS pick's panel
 * labels its Leadership LD, as the datasheet page beside it does.
 */
const UNIT_NAMES = { movement: 'M', toughness: 'T', save: 'Sv', wounds: 'W', leadership: 'LD', 'objective-control': 'OC' } as const

/** The unit only VS Data defines that a book offers under a name, as an attachment record names its hosts. */
export function vsOnlyEntryNamed(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const wanted = unitNameKey(name)
  return vsOnlyUnitsIn(loaded, catalogueId).find(({ unit }) => unitNameKey(vsUnitName(unit)) === wanted)?.entryId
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
  // Kept with the book's own index, which a book no army data holds gets anew each time (`attachmentIndexFor`).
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
    // Once in each role it joins the host in, as Cato Sicarius both leads and supports Victrix Honour Guard.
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
 * The reference page of a unit only VS Data defines, as a joiner names it: in the book of its own faction, as a Captain
 * in Terminator Armour a Dark Angels list takes prints in Space Marines'.
 */
function vsOnlyRoute(loaded: LoadedCatalogue, catalogueId: string, entryId: string, unit: Definition<'unit'>) {
  const ownFaction = (id: string) => vsArmyOf(loaded, id) === unit.data.faction
  const book = ownFaction(catalogueId) ? catalogueId : loaded.factions.find((faction) => ownFaction(faction.id))?.id
  return book ? ownReferenceRoute(loaded, book, entryId) : null
}

/**
 * The roles a record gives its unit with a host it names: the record's own where it names the host outright or none of
 * its entries does, and the role of each entry naming the host, so a host named both ways takes both, as Cato Sicarius
 * leads Victrix Honour Guard and, in some armies, supports them.
 */
function rolesWith(record: VsAttachment, target: string): Attachment['kind'][] {
  const roles = new Set((record.conditional ?? []).flatMap((entry) => (entry.targets?.includes(target) ? [entry.kind] : [])))
  return [...new Set([...(record.targets.includes(target) || !roles.size ? [roleOf(record)] : []), ...roles])]
}

/**
 * The hosts a unit's attachment record names, each the catalogue's datasheet of that name or a unit only VS Data defines,
 * in each role the record gives it: the role its entries for some armies give, as a Master of Executions supports Chosen
 * outside Pactbound Zealots, else the record's. Hosts it joins by keywords are named by them too, as an Inquisitor
 * leads BATTLELINE IMPERIUM INFANTRY units.
 */
function vsOnlyHosts(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatasheetRelationship[] {
  const record = attachmentIndexFor(loaded, catalogueId).attachments?.[entryId]
  if (!record) return []
  // A host is named with no page linked.
  const host = (target: string, kind: Attachment['kind']) => ({
    kind,
    name: target,
    entryId: vsOnlyEntryNamed(loaded, catalogueId, target) ?? null,
    route: null,
  })
  const conditional = record.conditional ?? []
  // Each word of a keyword capitalised, as "Jump Pack units".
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

/** The hosts its attachment record lets it lead beside another Leader, and which Leaders, as a datasheet's Leader rule notes them. */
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
 * The datasheet a VS pick fights from, a unit only VS Data defines or one a catalogue tree stands for alike: its name and
 * keywords, a Unit profile for each of its stat lines, and the abilities the pick holds by their VS Data records
 * (`vsDataId`), its core abilities by name. Its weapons and defence lines are VS Data's, which `vsFielding` reads by its
 * entry ID. Null for a pick with no VS build, and for one whose unit VS Data prints no lines for. A custom unit's lines
 * take its changed stats (`withCustomLines`).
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

/** `sheet` naming the lines whose invulnerable save a custom unit sets (`Datasheet.customSaves`). */
function withCustomSaves(sheet: Datasheet | null, custom: CustomUnit | undefined, lines: UnitLines): Datasheet | null {
  const customSaves = customSaveLines(custom, lines)
  return sheet && customSaves.length ? { ...sheet, customSaves } : sheet
}

/**
 * The army rules a VS-only unit's datasheet prints (vs-data#359) that act in the book's list (`actingArmyRules`) beside
 * the records it holds (`held`) and the shared rules VS Data gives it (`unitRules`): what its sheet lists among its faction
 * abilities, and what its CP gains read (`pickCpGains`). Not an Armiger's Code Chivalric in an Adepta Sororitas list.
 */
export function vsOnlyArmyRules(loaded: LoadedCatalogue, catalogueId: string, unit: Definition<'unit'>, held: readonly string[]) {
  const unitRules = loaded.vsRoster?.abilities?.unitRules?.[unit.id] ?? []
  return actingArmyRules(loaded, catalogueId, unit.data.armyRules ?? [], [...held, ...unitRules])
}

/**
 * The reference datasheet of a unit VS Data defines, as a book offers it under `entryId`, which no catalogue tree prints:
 * the sheet `vsOnlySheet` prints for the unit on its stat lines, with every ability its records and the wargear it is
 * offered bring. Null where VS Data holds no definitions.
 */
export function vsReferenceUnitSheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string, unit: Definition<'unit'>) {
  const lines = vsOnlyLines(loaded, catalogueId, entryId, unit.id) ?? []
  return vsUnitSheet(loaded, catalogueId, entryId, unit, { unit: unit.id }, lines, true)
}

/**
 * The sheet `vsOnlySheet` prints for `unit` under `entryId`, on `lines`, which may be none. With `offered`, its abilities
 * are every one the wargear it is offered brings, as a datasheet's every-weapon view holds them, rather than the pick's.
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
  // Who may join it: the units VS Data's records let.
  const joining = vsOnlyJoiners(loaded, catalogueId, unitName).filter((joiner) => joiner.entryId !== entryId)
  const relatedBy = (role: 'leader' | 'support') =>
    joining.filter((joiner) => joiner.kind === role).map(({ kind: _kind, ...joiner }) => joiner)
  const names = loaded.vsRoster?.abilities?.names ?? {}
  const offers = loaded.vsRoster?.abilities?.offers ?? {}
  const carried = offered ? vsOfferedAbilities(definitions, unit.id) : vsCarriedAbilities(definitions, picked)
  // Its Damaged ability by the name a datasheet prints it under, with the wounds VS Data types it at.
  const wounds = unit.data.coreAbilities?.flatMap((typed) => (typed.ability === 'damaged' ? [typed.wounds] : []))[0]
  const damaged = wounds === undefined ? undefined : `Damaged: 1-${wounds} Wounds Remaining`
  // The unit's own Damaged record, by its ID or by a name VS Data may already give a bracket in any spelling.
  const isDamaged = (id: string) => id.endsWith('.damaged') || /^damaged\b/i.test(names[id] ?? id)
  const nameOf = (id: string) => (damaged && isDamaged(id) ? damaged : (names[id] ?? id))
  const ability = (id: string, kind: AbilityKind): Datasheet['abilities'][number] => ({
    id: vsAbilityId(id),
    name: nameOf(id),
    description: null,
    kind,
    vsDataId: id,
    ...(offers[id] ? { offers: [...offers[id]] } : {}),
  })
  const held = [...new Set([...vsHeldAbilities(definitions, picked), ...(offered ? carried : [])])].filter(
    (id) => id !== picked.enhancement,
  )
  // A core ability a record of the unit's own also stands for, as a Ministorum Priest's Support, is read by that record,
  // which the sheet prints as that core ability (`heldKind`).
  const recorded = new Set(held.map((id) => (names[id] ?? id).toLowerCase()))
  const typedCore = new Set<string>()
  const core = (unit.data.coreAbilities ?? []).flatMap((typed): Datasheet['abilities'] => {
    const name = !typed.models && coreName(typed)
    if (name) typedCore.add(name.toLowerCase())
    return name && !recorded.has(name.toLowerCase()) ? [{ id: `core-ability:${typed.ability}`, name, description: null, kind: 'core' }] : []
  })
  // A held record is wargear's where wargear brings it, and a core ability where it stands for one the unit types, as a
  // Plasmancer's Support: a treed sheet prints that among its core abilities, and a record printed with the unit's own
  // would be left out beside the attachments that name the units it joins.
  const heldKind = (id: string): AbilityKind =>
    carried.has(id) ? 'wargear' : typedCore.has(nameOf(id).toLowerCase()) ? 'core' : 'datasheet'
  // The shared rules VS Data gives the unit (`unitRules`), as Strategic Commander, which a treed sheet prints among its
  // faction abilities (`vsReleasedAbilities`); one that is a core ability, as Super-heavy Walker on a Knight, among its core
  // abilities, once. The unit's own typing or record of it wins, as for its typed core abilities: a typing for some of
  // its models only doesn't become the whole unit's.
  const unitRules = loaded.vsRoster?.abilities?.unitRules?.[unit.id] ?? []
  const shared = unitRules.flatMap((id): Datasheet['abilities'] => {
    if (held.includes(id)) return []
    const rule = id.slice(id.indexOf('.') + 1)
    if (!isPlainCore(rule)) return [ability(id, 'faction')]
    const name = coreName({ ability: rule })!
    const typed = unit.data.coreAbilities?.some((each) => each.ability === rule)
    return typed || recorded.has(name.toLowerCase()) ? [] : [{ id: `core-ability:${rule}`, name, description: null, kind: 'core' }]
  })
  // Its army rules among its faction abilities as a treed sheet prints them, once (`vsOnlyArmyRules`).
  const armyRules = vsOnlyArmyRules(loaded, catalogueId, unit, held).map((id) => ability(id, 'faction'))
  // Its transport's Firing Deck, which VS Data types on the transport profile rather than among its core abilities.
  const firingDeck = definitions.get('transport-profile', unit.id)?.data.firingDeck
  if (firingDeck && !recorded.has(`firing deck ${firingDeck}`)) {
    core.push({ id: 'core-ability:firing-deck', name: `Firing Deck ${firingDeck}`, description: null, kind: 'core' })
  }
  const factionKeywords = new Set(unit.data.factionKeywords)
  const profiles = lines.map((line) => vsUnitLineProfile(definitions, line))
  const printed = [
    ...core,
    ...shared,
    ...armyRules,
    ...held.map((id) => ability(id, heldKind(id))),
    // A Damaged VS Data types with no record of the unit's own to read it by.
    ...(damaged && !held.some(isDamaged)
      ? [{ id: 'core-ability:damaged', name: damaged, description: null, kind: 'datasheet' as const }]
      : []),
  ]
  // Those its player took away (`removedAbilityIds`) are none of the unit's, and only named beside its own.
  const removed = new Set(picked.without)
  const isRemoved = (each: Datasheet['abilities'][number]) => removed.has(each.vsDataId ?? each.id)
  return {
    id: entryId,
    slug: '',
    referenceRoute: null,
    name: unitName,
    points: null,
    vsUnitId: unit.id,
    // Its faction keywords as a datasheet prints them, apart from the others.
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
    // VS Data's base for each of the unit's models, as a catalogue datasheet shows it, where its release keys one to the
    // entry and the entry stands for this unit, as an alias for another unit's never does; else its stat lines', as for a
    // unit only VS Data defines.
    baseSize:
      (vsUnitOf(loaded.vsProfiles, catalogueId, entryId) === unit.id ? baseSizeOf(loaded, entryId) : null) ?? profileBaseSize(profiles),
    transport: null,
    costs: [],
    attachments: vsOnlyHosts(loaded, catalogueId, entryId),
    ...vsLeadsBeside(loaded, catalogueId, entryId),
    leaders: relatedBy('leader'),
    supporters: relatedBy('support'),
    keywordRules: [],
  }
}

/** A VS Data stat line as a datasheet's Unit profile prints it, under `vs:<line>`, with its invulnerable save and base. */
export function vsUnitLineProfile(definitions: VsDataDefinitions, line: UnitLines[number]): Datasheet['profiles'][number] {
  const base = vsDataBaseSizeSchema.safeParse(definitions.get('unit-profile', line.id)?.data.baseSize)
  return printedUnitLine(`vs:${line.id}`, line, base.success ? lineBaseText(base.data, line.modelIds) : null)
}

/** Stat line values as a datasheet's Unit profile prints them under `id`, with their invulnerable save and base. */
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
    values: [
      ...Object.entries(UNIT_NAMES).flatMap(([kind, name]) => {
        const value = line.values[kind as keyof typeof UNIT_NAMES]
        return value === undefined ? [] : [{ name, value }]
      }),
      ...(Number.isFinite(save) ? [{ name: 'InSv', value: `${save}+` }] : []),
      // Its models' base, as a datasheet's Unit profile prints it in its Base column.
      ...(baseText ? [{ name: 'Base', value: baseText }] : []),
    ],
  }
}

/**
 * A Unit profile with the saves that hold against only some attacks, or under a condition, in its InSv column, as the
 * catalogue prints them, "5+ (Ranged)" or "4+*", where it holds no save against every attack (`vsUnitLineProfile`). The
 * page shows VS Data's typed saves in its place; the API and agents read the column.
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

/** The release a VS pick was built in: its saved rules version's where it is kept there, else the list's. */
export const vsReleaseOf = (loaded: LoadedCatalogue, vs: Pick<VsBuiltUnit, 'rulesVersion'>) =>
  (vs.rulesVersion && savedVersionOf(loaded, vs.rulesVersion)) || loaded

/** Each release's stat lines read from its records, once per release (`vsLinesOf`). */
const recordedLines = new WeakMap<object, VsProfilesIndex>()

/**
 * The stat lines `release` prints: the list's prebuilt index where it is the list's release and the host built one, else
 * read from that release's records, as `savedVersionOf` swaps only its roster data and a host builds no index for a
 * release other than the base, with weapon keywords spelled by the list's glossary.
 */
function vsLinesOf(loaded: LoadedCatalogue, release: LoadedCatalogue): VsProfilesIndex | undefined {
  const { vsRoster } = release
  if ((release === loaded && loaded.vsProfiles) || !vsRoster) return loaded.vsProfiles
  return remember(recordedLines, vsRoster, () =>
    vsProfilesIndex(vsRosterDefinitions(vsRoster), {}, null, loaded.keywords ?? [], () => undefined),
  )
}

/**
 * The loadout views of a VS pick no catalogue tree stands for, a unit only VS Data defines or a datasheet only a frozen
 * entry ID still names, from its VS build alone, read in the release that built it (`vsReleaseOf`), its stat and weapon
 * lines too (`vsLinesOf`). `selected` is its sheet as `vsOnlySheet` prints it with the weapons its carriers hold, each
 * holding VS Data's lines for the wargear it is and counted from them (`vsWeaponLines`); `available` holds every weapon
 * line of the unit and every ability the wargear it is offered brings. `carriers` stand on its stat lines
 * (`vsOnlyCarriers`). Its unit's lines are read by its VS Data unit, as a `vs:` entry's are, so a frozen entry reads the
 * same lines, with a custom unit's changed stats on them (`withCustomLines`). Null where that release has no record of the
 * unit.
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
  const held = vsWeaponLines(index, catalogueId, vsEntry, vs.carriers)
  const carriers = held?.carriers ?? vs.carriers
  const weapons = held?.weapons ?? []
  return {
    carriers: lines?.length ? vsOnlyCarriers(lines, carriers) : carriers,
    selected: loadoutSheet(selected, weapons, carriers),
    available: { ...available, profiles: [...available.profiles, ...weapons] },
  }
}

/** A VS pick's unit: the one a `vs:` entry stands for, else the one its build `vsUnit` names. */
const vsPickUnitOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string, vsUnit: string | undefined) =>
  vsOnlyUnitOf(loaded, catalogueId, entryId) ?? (vsUnit ? vsDefinitionsOf(loaded)?.get('unit', vsUnit) : undefined)

/**
 * The stat lines a VS pick fights on, as `vsOnlySheet` prints them: a unit only VS Data defines, or the unit its build
 * `vsUnit` names; none for any other pick. A build's unit stands whatever the index joins its entry to, since it is the
 * unit the pick is priced and armed as: a Legends or Crucible datasheet's, whose catalogue picks keep to the printed
 * datasheet (`battleFromDatasheet`), and a datasheet the catalogue still names `[Legends]` whose VS unit is a current one,
 * which the index won't join to it (`readsVsUnit`), as Damned Legionnaires. A custom unit's take its changed stats.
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

/**
 * A VS-only unit's carriers, each standing on the stat line VS Data prints for its model (`vs:<line>`), as its sheet's
 * profiles are, so a unit of several lines counts and allocates each model by its own. In a unit of several lines each
 * also holds its line's name among its keywords, which a save only that line holds is limited to (`vsOnlySaves`). A
 * carrier already placed, or of a model no line names, stays as it is.
 */
export function vsOnlyCarriers(lines: UnitLines, carriers: CombatCarrier[], profiles: readonly Datasheet['profiles'][number][] = []) {
  const lineOf = (model: string | undefined) =>
    lines.length === 1 && !lines[0]!.modelIds ? lines[0] : lines.find((line) => model !== undefined && line.modelIds?.includes(model))
  const printed = new Set(profiles.map((profile) => profile.id))
  return carriers.map((carrier) => {
    const line = carrier.modelProfileIds || carrier.unitWide ? undefined : lineOf(carrier.model)
    if (!line) return carrier
    const keywords = lines.length > 1 ? { keywords: [...(carrier.keywords ?? []), line.name] } : {}
    // A model bearing a piece its line prints a line of its own for, as a Tomb Blade's Shieldvanes, stands on that line
    // (`withVsShownCharacteristics`), the one for as many of it as it carries, as a Shas'vre's two Shield Drones, and one
    // bearing none on the line itself, else, where the sheet no longer prints it, on the first split from it.
    const held = Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) =>
      count > 0 ? [vsHeldCopies(ability, carrier.copies?.[ability])] : [],
    )
    const own = `vs:${line.id}`
    const bearing = printed.size ? vsSplitLineOf(own, held, [...printed], printed.has(own) ? own : undefined) : undefined
    return { ...carrier, modelProfileIds: [bearing ?? own], ...keywords }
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
