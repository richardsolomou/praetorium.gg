/**
 * Reports, for every datasheet the options map reads as a VS Data unit in a rules version (the current one, else
 * `--edition`), whether the builder offers a VS Data pick (`vsUnitChoices`, `vsUnitToggles`) what that version's catalogue
 * offers the BSData pick: the same sizes, the same wargear within reach and as many of each, the Warlord, every
 * allegiance, and as many Enhancements and upgrades under each of the book's Detachments. Counts, unit names and wargear
 * names only. With `--write`, the datasheets that agree, or differ only where VS Data follows the app, become the ones the
 * builder adds as VS Data picks in that version (its entry in `src/shared/vsNativeUnits.json`). Run it once per rules
 * version that keeps a VS Data release, each in its own process. With `--check`, it writes nothing and fails when the file
 * differs from what `--write` would leave, as CI's points lane runs it.
 *
 *   pnpm exec tsx scripts/vsDataChoiceParity.ts [catalogue directory] [--edition <rules version>] [--unit <id>]... [--list] [--write | --check] [--json <file>]
 *
 * `--unit` compares only the datasheets named, and cannot be combined with `--write` or `--check`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import rawOptions from '../catalogue/legacy-ids/options.json' with { type: 'json' }
import rawUnits from '../catalogue/legacy-ids/units.json' with { type: 'json' }
import keywordRulings from './vsDataKeywordRulings.json' with { type: 'json' }
import { legacyIdsSchema, legacyOptionsSchema } from '../src/core/legacyIds'
import type { RosterPick } from '../src/core/roster'
import { type Definition, definitionAndTarget, targetOf } from '../src/core/catalogue'
import { fieldedCount, fieldedPerStored } from '../src/core/collective'
import { weaponProfiles } from '../src/core/combatLoadout'
import type { Selection } from '../src/core/evaluate'
import { buildRosterPick } from '../src/shared/rosterDatasheetContext'
import {
  isUnitCompositionChoice,
  VS_ALLEGIANCE,
  VS_ENHANCEMENT,
  VS_MODELS,
  VS_UPGRADE,
  vsFirstPick,
  vsUnitChoices,
  vsUnitToggles,
} from '../src/core/unitChoices'
import { type Per, vsDataConstructionSchema, vsDataDefinitions } from '../src/core/vsDataConstruction'
import {
  armyOpens,
  carried,
  modelCounts,
  type VsRosterUnit,
  vsCarriedAbilities,
  vsHeldAbilities,
  vsLinkedAbilities,
  vsOfferedAbilities,
} from '../src/core/vsDataRoster'
import { vsFirstFielding, vsResized, vsUnitOptions, vsUnitProblems, vsWithChoice } from '../src/core/vsDataUnit'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { editionCatalogueId } from '../src/core/catalogueEdition'
import { unitIdsIn } from '../src/shared/cataloguePicker'
import { vsOnlyUnitsIn } from '../src/shared/vsDataOffers'
import { isOfferedToLists } from '../src/shared/vsDataPicks'
import { datasheetsOf } from '../src/shared/catalogueIndex'
import { rosterDetachments } from '../src/shared/rosterDetachments'
import { calculateCombat, DEFAULT_COMBAT_OPTIONS } from '../src/core/combat'
import { combatAttacks } from '../src/core/combatScenario'
import { noExclusions, resolveCombatRequest, strongestWeaponPreferences } from '../src/core/combatMatchup'
import { activeCombatRules } from '../src/core/combatRules'
import { combatUnitTarget } from '../src/core/combatUnit'
import { combatKeyword, normalizeCombatKeyword, WEAPON_ABILITY_KINDS } from '../src/core/combatKeywords'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { rosterLoadoutDatasheets } from '../src/shared/rosterReads'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { archivedSnapshot } from './lib/archivedSnapshot'
import { legacyIds } from './lib/vsDataRosters'
import { same } from '../src/shared/vsDataModelNames'
import { modelNamedLines } from './lib/modelNamedLines'
import { wargearNamedLines } from './lib/wargearNamedLines'
import { leaves, vsSpelling, vsWargear } from '../src/shared/wargearSpellings'
import { inBook } from '../src/shared/vsDataPoints'
import { vsDataRecordOfBsdata } from '../src/shared/vsData'
import { vsRecordFactsOf } from '../src/shared/vsDataLegality'
import { invulnerableSaveOf } from '../src/shared/textFacts'
import { vsShellIn } from '../src/shared/vsDataShell'
import { heldOnlyWhileChosen } from '../src/shared/catalogue'
import { boundedGroups, sizeOf } from '../src/core/unitSize'
import { UNBOUNDED } from '../src/core/definitions'
import { vsAbilityId } from '../src/core/vsDataBuild'
import type { ChoiceParityResult } from './lib/progress'
import {
  abilitiesAgree,
  bearerSaveLines,
  deadOverrides,
  deadRulings,
  type SettledDifference,
  optionGrantsAgree,
  parityListing,
  bearerLineReached,
  type Bearing,
  bearingOf,
  canonical,
  legalMost,
  onlyKeywordsAdded,
  optionalModelGroups,
  profileFamiliesAgree,
  sheetDelta,
  changeAlone,
  classDelta,
  abilityBase,
  classedAbilityName,
  foldedBase,
  capacityIn,
  TRANSPORT,
  type SheetClass,
  sizesWithOptionalModels,
  vsAlternateFieldings,
  vsChoiceWitness,
  vsLegalFieldings,
  vsLegalSteps,
  vsPairFielding,
  withBearerSaves,
} from './lib/choiceParity'
import { carriedKeywords } from './lib/carriedKeywords'
import { VS_DATA_GAPS, VS_DATA_STANDS } from './lib/vsDataSheetRulings'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    edition: { type: 'string' },
    list: { type: 'boolean', default: false },
    write: { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
    json: { type: 'string' },
    unit: { type: 'string', multiple: true },
  },
})
const only = values.unit && new Set(values.unit)
if (values.write && values.check) throw new Error('--write and --check exclude each other')
const enrolling = values.write || values.check
if (only && enrolling) throw new Error('--write and --check need every datasheet compared, not just --unit')
const directory = archivedSnapshot(positionals[0] ?? 'catalogue-data')
const version = readCatalogueComposition(directory)?.editions.find((entry) =>
  values.edition ? entry.edition.id === values.edition : entry.base,
)
if (!version) throw new Error(`${directory} has no rules version ${values.edition ?? '(base)'}`)
const constructionFile = path.join(
  directory,
  'summaries',
  `${version.base ? (version.summaries ?? version.edition.id) : version.edition.id}.construction.json`,
)
if (!fs.existsSync(constructionFile)) throw new Error(`${version.edition.id} keeps no VS Data release`)
const definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(constructionFile, 'utf8'))))
/** A VS Data unit's typed main transport capacity: its transport profile's first pool, where it has one. */
const vsCapacityOf = (unit: string): number | undefined => definitions.get('transport-profile', unit)?.data.capacity?.loads[0]?.[0]?.limit
/**
 * What VS Data says of a build's abilities in its own form, for the ruled classes (`classDelta`): the abilities its held
 * and offered records grant as written, and those the wargear it offers brings where the build carries none of it, by name.
 */
function vsAbilityForms(unit: VsRosterUnit) {
  const names = loaded.vsRoster?.abilities?.names ?? {}
  const offered = vsOfferedAbilities(definitions, unit.unit)
  const held = vsHeldAbilities(definitions, unit)
  const granted = [...held, ...offered].flatMap((id) =>
    (vsRecordFactsOf(loaded, `ability:${id}`)?.abilityGrants?.grants ?? []).flatMap((grant) => ('written' in grant ? [grant.written] : [])),
  )
  return {
    granted,
    offered: [...offered].flatMap((id) => (held.has(id) ? [] : [names[id] ?? id])),
  }
}
function versionSnapshot() {
  if (version!.base) return loadSnapshot(directory)
  const editions = catalogueEditionLoaders(
    directory,
    () => null,
    () => null,
  )
  const catalogueId = editionCatalogueId(version!.edition.id, version!.edition.catalogueIds[0]!)
  const catalogue = editions.catalogueFor(catalogueId)
  if (!catalogue) throw new Error(`${version!.edition.id} has no catalogue`)
  return { catalogue, rules: editions.rulesFor(catalogueId) }
}
const { catalogue: loaded, rules } = versionSnapshot()
const ids = legacyIds()
const allegianceOf = legacyIdsSchema.parse(rawUnits).allegiances ?? {}
// A catalogue choice the map leaves unmatched only keeps an import of it a catalogue pick (`legacyOptionSelections`), so
// what the builder offers is compared for every mapped datasheet.
// The unit is the one the builder fields the datasheet as in this rules version (`vsUnitIdOf`).
const mapped = new Map(
  Object.keys(legacyOptionsSchema.parse(rawOptions).units).flatMap((entryId) => {
    const unit = loaded.vsRoster?.units[entryId]
    return unit && definitions.get('unit', unit) ? [[entryId, unit] as const] : []
  }),
)
const bsdataDetachments = new Map<string, string[]>()
for (const [bsdata, vs] of Object.entries(ids.detachments)) bsdataDetachments.set(vs, [...(bsdataDetachments.get(vs) ?? []), bsdata])
/** The BSData Detachment a catalogue offers for a VS Data one, of the several rules versions' IDs the frozen map holds. */
const detachmentOf = (catalogueId: string, vs: string) =>
  bsdataDetachments.get(vs)?.find((id) => rosterDetachments(loaded, catalogueId, [id]).chosen.length === 1)

const pricing = (catalogueId: string, pick: RosterPick, detachmentIds: string[] = []) =>
  calculateRosterPrice(savedRosterPriceInput({ catalogueId, detachmentIds, disposition: null, limit: 2000, picks: [pick] }), loaded, rules)
type Priced = NonNullable<ReturnType<typeof pricing>>['units'][number]
const priceOf = (catalogueId: string, pick: RosterPick, detachmentIds: string[] = []): Priced | undefined =>
  pricing(catalogueId, pick, detachmentIds)?.units[0]
/** What the catalogue's own checks find wrong with a list of one pick, each error once. */
const errorsOf = (priced: ReturnType<typeof pricing>) =>
  new Set((priced?.errors ?? []).map((error) => JSON.stringify([error.entryId, error.message])))
/** Whether a catalogue entry counts models: a model, or a group whose entries are all models, through any link. */
const holdsModels = (definition: Definition | undefined): boolean => {
  if (!definition) return false
  const target = targetOf(definition, loaded.index.definitions)
  if ('type' in target && target.type) return target.type === 'model'
  const entries = [...(target.selectionEntries ?? []), ...(target.entryLinks ?? []), ...(target.selectionEntryGroups ?? [])]
  return entries.length > 0 && entries.every(holdsModels)
}
// The form the catalogue's own constraints report in (`evaluate`), each on the entry whose count it limits. A count
// read per holder can be fractional, as half a weapon two models share.
const CONSTRAINT = /^(needs at least|allows at most) \d+(?:\.\d+)?, has \d+(?:\.\d+)?$/
/**
 * The catalogue's own model-count constraints a list of one pick breaks: those on a model or a group of models, as a
 * Corsair Voidscarred squad's Voidscarred group needing four. A limit on wargear, as Atalan Jackals' one grenade launcher,
 * is no limit on size, and neither is VS Data's own size check, which the catalogue pick is read against as well.
 */
const compositionErrors = (priced: ReturnType<typeof pricing>) =>
  (priced?.errors ?? []).filter((error) => CONSTRAINT.test(error.message) && holdsModels(loaded.index.definitions.get(error.entryId)))
const price = (catalogueId: string, entryId: string, detachmentIds: string[], models?: number) =>
  priceOf(catalogueId, { entryId, ...(models ? { models } : {}) }, detachmentIds)
/** Whether the catalogue builds a pick at exactly `size` models, breaking none of its model-count constraints. */
const fieldsExactly = (catalogueId: string, pick: RosterPick, size: number) => {
  const priced = pricing(catalogueId, { ...pick, models: size })
  return priced?.units[0]?.size.models === size && !compositionErrors(priced).length
}
/**
 * The sizes BSData fields a datasheet at, where they differ from VS Data's: those of the catalogue's size range (`admits`)
 * it builds within its model-count constraints, as a Corsair Voidscarred squad of fewer than five breaks its Voidscarred
 * group's, and the totals each optional model group its size leaves out adds (`optionalModelGroups`), which VS Data's
 * sizes count, as Wolf Guard Headtakers' 3 or 6 Headtakers with none, 3 or 6 Hunting Wolves field 3, 6 or 12.
 */
function bsdataSizes(catalogueId: string, entryId: string, plain: Priced, admits: readonly number[]) {
  const sized = admits.filter((size) => fieldsExactly(catalogueId, { entryId }, size))
  const selection = buildRosterPick(loaded, catalogueId, [], { entryId })?.selection
  if (!selection) return sized
  // Each group is grown through the choice the catalogue offers its models by.
  const groups = optionalModelGroups(boundedGroups(selection, loaded.index), sizeOf(selection, loaded.index).path, UNBOUNDED).flatMap(
    (group) => {
      const key = group.adjust.slice(0, -1).join('/')
      const optionId = group.adjust.at(-1)!
      const choice = plain.choices.find((candidate) => candidate.key === key && candidate.options.some((option) => option.id === optionId))
      return choice ? [{ ...group, choice, optionId }] : []
    },
  )
  return sizesWithOptionalModels(sized, admits, groups, (body, { choice, optionId }, count) => {
    const pick: RosterPick | null =
      choice.room > 1
        ? { entryId, spreads: { [choice.key]: { [optionId]: count } } }
        : count === 1
          ? { entryId, choices: { [choice.key]: optionId } }
          : null
    return pick !== null && fieldsExactly(catalogueId, pick, body + count)
  })
}
/**
 * BSData categories its own checks read that no datasheet prints, which VS Data carries as allies, a Detachment's
 * conditional keyword (Shadow Legion) and allegiances (Undivided) instead: they say nothing about the datasheet a player sees.
 */
const legalityCategory = (keyword: string) => keyword.startsWith('allies') || ['shadowlegion', 'undivided'].includes(keyword)
const keywordsOf = (keywords: readonly string[] = []) =>
  [...new Set(keywords.map(same).filter((keyword) => !legalityCategory(keyword)))].toSorted().join()
/** A catalogue pick's keywords: its unit's, and those its carried wargear gives. */
const bsdataKeywordsOf = (catalogueId: string, pick: RosterPick, unit = priceOf(catalogueId, pick)) =>
  keywordsOf([...(unit?.keywords ?? []), ...carriedKeywords(loaded, catalogueId, pick)])

/** Differences where VS Data follows the app, which leave a datasheet VS-native. */
const LISTED_SIZES = 'sizes the field manual lists'
const SPELLINGS = 'Enhancement spellings'
/** A characteristic a VS build's carried wargear changes on its sheet, credited to the ability, which the catalogue prints unchanged. */
const CARRIED_STATS = 'stats changed by carried wargear'
const accepted = (check: string) =>
  check === LISTED_SIZES || check === SPELLINGS || check === CARRIED_STATS || check.endsWith(' (ruled for VS Data)')

/** How many single-letter edits turn one name into the other. */
function distance(one: string, other: string) {
  let row = Array.from({ length: other.length + 1 }, (_, at) => at)
  for (let i = 1; i <= one.length; i++) {
    const next = [i]
    for (let j = 1; j <= other.length; j++)
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (one[i - 1] === other[j - 1] ? 0 : 1))
    row = next
  }
  return row[other.length]!
}

/**
 * A ruling's units and detail test for differences reviewed one by one: each unit, by VS Data unit ID, with the exact
 * details its review settled, so a difference that moves on any target, or a new one, stays a difference.
 */
const reviewed = (details: Readonly<Record<string, readonly string[]>>) => ({
  units: new Set(Object.keys(details)),
  detail: (detail: string, unit: string) => details[unit]?.includes(detail) ?? false,
})

/** Each sheet item a `ruledItems` ruling names, by its reason, and those a difference reached, for `deadRulings`' report. */
const namedItems = new Map<string, { items: Readonly<Record<string, readonly string[]>>; reached: Set<string> }>()
/**
 * A datasheet ruling settling the sheet items (`classDelta`) a review read unit by unit, by VS Data unit ID, each exactly,
 * so an item that changes, or a new one, stays a difference, and an item no difference reaches any more is reported.
 */
const ruledItems = (why: string, items: Readonly<Record<string, readonly string[]>>) => {
  const reached = new Set<string>()
  namedItems.set(why, { items, reached })
  return {
    check: 'datasheet',
    units: new Set(Object.keys(items)),
    detail: /^characteristics or abilities differ/,
    delta: (item: string, unit: string) => Boolean(items[unit]?.includes(item) && reached.add(`${unit}\t${item}`)),
    why,
  }
}

/** The Acastus Knights, Imperial and Chaos, which the v1.7 errata make CHARACTERs. */
const ACASTUS_KNIGHTS = [
  'imperial-knights.acastus-knight-asterius',
  'imperial-knights.acastus-knight-porphyrion',
  'chaos-knights.chaos-acastus-knight-asterius',
  'chaos-knights.chaos-acastus-knight-porphyrion',
]
/**
 * Whether a sheet item is a BSData line VS Data shows without its InSv column, where the column is the only value between
 * them: a save an ability VS Data offers the unit gives in its rule's `invulnerableSave`, as Conversion Field's 4+, or a
 * "-", where neither side gives the line a save of its own.
 */
function saveInOptionRule(item: string, unit: string) {
  const match = item.match(/^no VS build reaches [^:]+:(.+?) \(VS builds show (.+)\)$/)
  if (!match) return false
  const line = match[1]!.split('/')
  const shown = new Set(match[2]!.split(' or '))
  const given = new Set(
    [...vsOfferedAbilities(definitions, unit)].flatMap((id) => vsRecordFactsOf(loaded, `ability:${id}`)?.invulnerableSave ?? []),
  )
  return line.some((value, at) => (value === '-' || given.has(value)) && shown.has(line.toSpliced(at, 1).join('/')))
}
/**
 * Differences settled against the rules version's app build, where VS Data's reading stands: a check, the datasheets by
 * name (any book's) or VS Data unit ID (one book's), and the detail each difference states. Add a row only for a ruling the VS Data gaps work recorded
 * (the K1, K2 and K4 settlements of the VS Data gaps), or for an erratum of the rules version, or a change of the app build,
 * that VS Data reads and BSData doesn't yet, citing the erratum, the build or the dated publisher source.
 */
const RULED: {
  check: string
  /**
   * Any datasheet, or the datasheets named one by one: a Set of VS Data unit IDs and names, a name standing for each
   * book's datasheet of it, so the unused-ruling guard (`deadRulings`) reports each that no longer differs.
   */
  units: 'any' | ReadonlySet<string>
  /**
   * The detail each difference states, or a test of it and the VS Data unit ID it is of where a pattern can't say it, as
   * one keyword added and nothing else, or the exact damage reviewed for each unit (`reviewed`).
   */
  detail: RegExp | ((detail: string, unit: string) => boolean)
  /**
   * For a datasheet ruling, the items of the sheets' differences (`classDelta`) it settles, or a test of each and the VS
   * Data unit ID it is of (`ruledItems`). A difference is settled when rulings settle each of its items.
   */
  delta?: RegExp | ((item: string, unit: string) => boolean)
  why: string
}[] = [
  {
    check: 'keywords',
    // By VS Data unit ID: the datasheets O reviewed, apart from the Cybernetica Datasmith (vs-data#229) and the Daemonic Herald.
    units: new Set(keywordRulings),
    detail: /.*/,
    why: 'VS Data follows the app (build 995): its plural and name keywords stand, and Recon Augury, Harlequin Allies and the categories BSData gives wargear such as Terminator Armour are no keywords any source prints',
  },
  {
    check: 'keywords',
    units: new Set(['tau-empire.tiger-shark']),
    detail: /^BSData aircraft,fly,tauempire,tigershark,vehicle, VS Data aircraft,fly,tauempire,tigershark,transport,vehicle$/,
    why: 'the app (build 995) gives the Transport Bay’s bearer TRANSPORT, which VS Data grants (vs-data-tools#300; gdc:unit-ability:55b3aceb-df4e-5d5f-9865-cc95d73f3cf2)',
  },
  {
    check: 'warlord',
    units: new Set(['Rein and Raus', 'Ravenwing Command Squad']),
    detail: /VS Data offers it/,
    why: 'neither the app nor the Legends sheet bars it from the Warlord role',
  },
  {
    check: 'warlord',
    units: 'any',
    detail: /BSData offers it, VS Data withholds it/,
    why: 'the core Select Warlord step takes a unit of the army faction, and the app flags Harlequins and ties the Ynnari to Yvraine or the Yncarne',
  },
  {
    check: 'enhancements',
    units: 'any',
    detail:
      /^(Gladius Task Force: only BSData standardoftheemperorascendant|Shadow Legion: only BSData [a-z, ]+|Pactbound Zealots: (only BSData talismanofburningblood )?only VS Data eyeoftzeentch|Cabal of Chaos: only BSData [a-z, ]+|[A-Za-z ’'-]+: only VS Data (murderforgedentity|furiousassault|leonineferocity, lightningdescent|reconstar|deepeningmadness|immovableconquerors|gunneryhonours, redoubtablemachinespirit|artificersarcophagus, venerablechampion))$/,
    why: 'VS Data follows the app: the Standard needs ANCIENT, Shadow Legion admits no Daemon Prince, Pactbound psykers bear no Khorne mark, Cabal of Chaos follows the allegiance taken, and these Detachment upgrades take non-Characters',
  },
  {
    check: 'wargear counts',
    units: new Set(['Seraphim Squad']),
    detail: /^(ministorum-hand-flamer|inferno-pistol):/,
    why: 'the app (build 995) gives Seraphim 8 hand flamers or inferno pistols at 10 models',
  },
  {
    check: 'wargear',
    units: new Set(['Wulfen']),
    detail: /^only VS Data offers death-totem$/,
    why: 'the card gives Wulfen a death totem',
  },
  {
    check: 'wargear',
    units: new Set(['Scourges with Heavy Weapons', 'Scourges with Shardcarbines']),
    detail:
      /^only (VS Data offers (power-weapon|splinter-pistol|blast-pistol)|BSData offers 1-(blast|splinter)-pistol-and-1-power-weapon)$/,
    why: 'the card gives the Scourges’ Solarite their pistol and power weapon apart',
  },
  {
    check: 'wargear',
    units: new Set(['Wulfen with Storm Shields']),
    detail: /^only (BSData offers storm-shield|VS Data offers death-totem)$/,
    why: 'the card gives these Wulfen a death totem and no shield wargear: their 4+ invulnerable save is on the datasheet',
  },
  {
    check: 'wargear',
    units: new Set(['adepta-sororitas.canoness']),
    detail: /^only VS Data offers rod-of-office$/,
    why: 'the app (build 995) lets a Canoness with a plasma pistol and a power weapon take a Rod of Office, which BSData does not offer',
  },
  {
    check: 'wargear',
    units: new Set(['black-templars.emperors-champion']),
    detail:
      /^only BSData offers (master-of-arms|epitome-of-piety|instrument-of-the-emperor|adaptable-executioner|inspirational-fighter|front-line-crusader)$/,
    why: 'no app build prints the Anointed Emperor’s Champion’s vows: the card gives a black sword and bolt pistol',
  },
  {
    check: 'keywords',
    units: new Set(['black-templars.emperors-champion']),
    detail: /.*/,
    why: 'the Emperor’s Champion’s own BSData entry prints VS Data’s keywords; only its Anointed copy differs',
  },
  {
    check: 'wargear',
    units: new Set(['aeldari.phantom-titan']),
    detail: /^only BSData offers 1-phantom-pulsar$/,
    why: 'the app (build 995) gives the pulsar as a bundle with a wraith glaive, the same loadout BSData shapes otherwise',
  },
  {
    check: 'wargear',
    units: new Set(['aeldari.troupe']),
    detail: /^only VS Data offers flip-belt$/,
    why: 'every Troupe model carries a flip belt, as the card prints',
  },
  {
    check: 'enhancements',
    units: new Set(['astra-militarum.ratlings']),
    detail: /^Abhuman Auxiliaries: only BSData sharpeyeslightfingers only VS Data sharpeyes$/,
    why: 'the app (build 995) names the Enhancement Sharp Eyes',
  },
  {
    check: 'wargear counts',
    units: new Set(['genestealer-cults.atalan-jackals']),
    detail: /^(mining-laser|atalan-incinerator):/,
    why: 'any number of Wolfquads may swap their heavy stubber, as the card prints',
  },
  {
    check: 'wargear',
    units: new Set(['tau-empire.pathfinder-team']),
    detail: /^only (BSData offers drone-burst-cannon|VS Data offers recon-drone)$/,
    why: 'the card offers a recon drone, which equips the bearer with its drone burst cannon; BSData lists the cannon on its own',
  },
  {
    check: 'wargear',
    units: new Set(['necrons.triarch-praetorians']),
    detail: /^only (BSData offers particle-caster-and-voidblade|VS Data offers (particle-caster|voidblade))$/,
    why: 'the app (build 995) takes the particle caster and voidblade together for the squad, the same legality BSData shapes as one bundle',
  },
  {
    check: 'sizes',
    units: new Set(['tau-empire.tidewall-shieldline']),
    detail: /^BSData 1, VS Data 1\/2$/,
    why: 'the app (build 995) fields the defence platform as a second model',
  },
  {
    check: 'wargear',
    units: new Set(['tau-empire.tidewall-shieldline']),
    detail: /^only BSData offers tidewall-defence-platform$/,
    why: 'the app (build 995) fields the defence platform as a model, not wargear',
  },
  {
    check: 'enhancements',
    units: new Set(['deathwatch.watch-master']),
    detail: /^Deathwatch Support has no BSData Detachment$/,
    why: 'Deathwatch Support is a Space Marines chapter Detachment in the app (build 995), which BSData has no copy of',
  },
  {
    check: 'sizes',
    units: new Set([
      'thousand-sons.chaos-spawn',
      'Canis Rex',
      'Webway Gate',
      'Wall of Martyrs Defence Line',
      'Shadow Spectres',
      'Neurogaunts',
    ]),
    detail: /.*/,
    why: 'VS Data takes the unit composition the app or the PDF prints',
  },
  {
    check: 'wargear',
    units: new Set([
      'Azrael',
      'Commissar Graves',
      'Hemlock Wraithfighter',
      'Hornet',
      'Karandras',
      'Death Jester',
      'Shadowseer',
      'Solitaire',
      'Troupe Master',
      'Macharius Omega',
      'Commander Shadowsun',
      'Soul Grinder',
      'Canis Rex',
      'The Twin Lance',
      'Lady Malys',
      'Tesseract Vault',
    ]),
    detail: /.*/,
    why: 'the app prints this wargear one-sided, or spells it as VS Data does',
  },
  {
    check: 'allegiance',
    units: new Set(['Soul Grinder']),
    detail: /.*/,
    why: 'the app prints one Soul Grinder datasheet per god, each with its own allegiance',
  },
  {
    check: 'simulator',
    units: new Set([
      'aeldari.falcon',
      'space-marines.relic-razorback',
      'tau-empire.crisis-fireknife-battlesuits',
      'tau-empire.crisis-starscythe-battlesuits',
      'tau-empire.kroot-war-shaper',
      'tau-empire.kroot-lone-spear',
      'imperial-knights.canis-rex',
      'thousand-sons.chaos-spawn',
      'world-eaters.chaos-rhino',
      'chaos-space-marines.havocs',
      'death-guard.helbrute',
      'titan-legions.warhound-titan',
      'titan-legions.reaver-titan',
      'titan-legions.warlord-titan',
      'titan-legions.warbringer-nemesis-titan',
      'chaos-titan-legions.chaos-warhound-titan',
      'chaos-titan-legions.chaos-reaver-titan',
      'chaos-titan-legions.chaos-warlord-titan',
      'chaos-titan-legions.chaos-warbringer-nemesis-titan',
      'space-marines.victrix-honour-guard',
      'imperial-knights.armiger-moirax',
      'chaos-knights.war-dog-moirax',
      'tau-empire.taunar-supremacy-armour',
      'aeldari.dire-avengers',
    ]),
    // A weapon scoring nothing is the simulator missing its profile, not a loadout, so that stays a difference.
    detail: /^(?!.*\bnone\b)/,
    why: 'VS Data starts these on the default loadout the app (build 995) prints, so their damage differs from BSData’s',
  },
  {
    check: 'simulator',
    units: new Set(['space-marines.captain-titus', 'astra-militarum.militarum-tempestus-command-squad']),
    detail: /^(?!.*\bnone\b)/,
    why: 'BSData bakes an ability that applies only when chosen or toggled into the weapon profile; VS Data keeps it a simulator rule, off until the player turns it on',
  },
  {
    check: 'simulator',
    units: new Set(['imperial-agents.subductor-squad']),
    detail: /^(?!.*\bnone\b)/,
    why: 'Slice 2’s ruling: the Cyber-mastiff attacks with its mechanical bite, a profile BSData’s carrier names but its sheet never prints',
  },
  {
    check: 'simulator',
    units: new Set(['imperial-agents.exaction-squad']),
    detail: /^(?!.*\bnone\b)/,
    why: 'Slice 2’s ruling: the Cyber-mastiff attacks with its mechanical bite, a profile BSData’s carrier names but its sheet never prints',
  },
  {
    check: 'simulator',
    units: new Set(['imperial-agents.vigilant-squad']),
    detail: /^(?!.*\bnone\b)/,
    why: 'Slice 2’s ruling: the Cyber-mastiff attacks with its mechanical bite, a profile BSData’s carrier names but its sheet never prints',
  },
  {
    check: 'simulator',
    units: new Set(['adepta-sororitas.saint-celestine']),
    detail: /^(?!.*\bnone\b)/,
    why: 'Slice 2’s ruling: the Geminae Superia attack with their bolt pistols and power weapons, profiles BSData’s carrier names but its sheet never prints',
  },
  {
    check: 'simulator',
    ...reviewed({
      'space-wolves.wolf-scouts': [
        'BSData ranged 7.08, melee 6.95, VS Data ranged 3.70, melee 3.67 against Intercessors',
        'BSData ranged 2.96, melee 1.61, VS Data ranged 1.48, melee 0.84 against a Land Raider',
      ],
    }),
    why: 'Slice 2’s ruling: VS Data starts on the app’s (build 995) default, six Wolf Scouts where BSData fields twelve',
  },
  // K4 settlements (richardsolomou-hedge#154, praetorium.gg#3351): app build 1008 prints none of these datasheets, so each
  // reads the dated Faction Pack VS Data sources the unit from, and the MFM 1.7 Core Rules.
  {
    check: 'wargear',
    ...reviewed({
      'imperial-agents.enthroned-agent': [
        'only VS Data offers force-weapon',
        'only VS Data offers warp-grasp',
        'only VS Data offers psychic-shock-wave',
        'only VS Data offers unholy-gaze',
      ],
      'imperial-agents.martial-agent': [
        'only VS Data offers force-weapon',
        'only VS Data offers warp-grasp',
        'only VS Data offers psychic-shock-wave',
        'only VS Data offers unholy-gaze',
      ],
    }),
    why: 'BSData offers the same four weapons behind the same two steps, an Ordo specialism that unlocks Oracular Gifts and Oracular Gifts making the agent a PSYKER, a build this comparison’s reach doesn’t take; VS Data gates them the same way',
  },
  // Xenos and Chaos rulings (O1-b): MFM 1.7 readings the O1 triage settled against the December 2026 errata and the app,
  // each scoped to its unit and the exact difference its review read.
  {
    check: 'enhancements',
    ...reviewed({
      'leagues-of-votann.arkanyst-evaluator': ['Hearthfyre Arsenal: only VS Data gravitonvault'],
      'leagues-of-votann.einhyr-champion': ['Hearthfyre Arsenal: only VS Data gravitonvault'],
      'leagues-of-votann.grimnyr': ['Hearthfyre Arsenal: only VS Data gravitonvault'],
      'leagues-of-votann.kahl': ['Hearthfyre Arsenal: only VS Data gravitonvault'],
      'leagues-of-votann.memnyr-strategist': ['Hearthfyre Arsenal: only BSData farstrydernode only VS Data farstrydrnode, gravitonvault'],
      'leagues-of-votann.brokhyr-iron-master': [
        'Hearthfyre Arsenal: only BSData farstrydernode only VS Data farstrydrnode, mantleofelders',
      ],
    }),
    why: 'the Leagues of Votann errata for MFM 1.7 lets any LEAGUES OF VOTANN model take Graviton Vault and an IRON-MASTER or MEMNYR STRATEGIST take Mantle of Elders, as VS Data offers them, and the app spells the Fârstrydr Node so',
  },
  {
    check: 'enhancements',
    ...reviewed({
      'drukhari.succubus': ['Exhibition of Slaughter: only VS Data preludeperformer'],
      'tyranids.carnifexes': ['Crusher Stampede: only VS Data enhancedsenses'],
    }),
    why: 'the MFM 1.7 errata replace Periapt of Torments with Prelude Performer, a SUCCUBUS Enhancement, and Null Nodes with Enhanced Senses, a CARNIFEXES upgrade, as VS Data offers them',
  },
  {
    check: 'sizes',
    ...reviewed({ 'genestealer-cults.atalan-jackals': ['BSData 5/6/7/8/9, VS Data 5/6/7/8/9/10'] }),
    why: 'the Genestealer Cults errata for MFM 1.7 fields Atalan Jackals at up to 10 models, as VS Data does',
  },
  {
    check: 'wargear',
    ...reviewed({ 'orks.grot-tanks': ['only BSData offers grot-tank-w-additional-weapon'] }),
    why: 'the app gives one Grot Tank in every 4 an additional weapon as a wargear option, as VS Data does, where BSData fields that tank as a model of its own: the same choice',
  },
  {
    check: 'keywords',
    ...reviewed({
      'chaos-daemons.furies': [
        'BSData chaos,daemon,fly,furies,infantry,legionesdaemonica, VS Data chaos,daemon,fly,furies,infantry,khorne,legionesdaemonica',
      ],
      'chaos-daemons.giant-chaos-spawn': [
        'BSData chaos,giantchaosspawn,legionesdaemonica,monster, VS Data chaos,giantchaosspawn,khorne,legionesdaemonica,monster',
      ],
      'chaos-daemons.spined-chaos-beast': [
        'BSData chaos,legionesdaemonica,monster,spinedchaosbeast, VS Data chaos,khorne,legionesdaemonica,monster,spinedchaosbeast',
      ],
    }),
    why: 'these Legends daemons must swear one of the four Daemonic Allegiances, each giving its god’s keyword, and the comparison swears the VS pick to the allegiance the frozen legacy map gives each BSData entry, KHORNE, where BSData leaves the allegiance out of the unit’s keywords',
  },
  {
    check: 'wargear',
    ...reviewed({
      'chaos-space-marines.decimator': ['only BSData offers twin-decimator-claw', 'only VS Data offers twin-decimator-claws'],
    }),
    why: 'the app spells the Decimator’s twin decimator claws in the plural',
  },
  {
    check: 'wargear counts',
    ...reviewed({ 'chaos-space-marines.decimator': ['decimator-claw: BSData up to 1, VS Data up to 2 at 1'] }),
    why: 'the app lets each of the Decimator’s two butcher cannons become a hellflamer and a decimator claw, so it can carry two claws, where BSData offers one',
  },
  {
    check: 'simulator',
    ...reviewed({
      'space-marines.assault-squad-with-jump-packs': [
        'BSData ranged 1.70, melee 3.55, VS Data ranged 0.37, melee 2.22 against Intercessors',
        'BSData ranged 0.65, melee 1.26, VS Data ranged 0.09, melee 0.74 against a Land Raider',
      ],
      'space-marines.chaplain-venerable-dreadnought': [
        'BSData ranged 1.75, melee 3.70, VS Data ranged 1.48, melee 3.70 against Intercessors',
        'BSData ranged 0.39, melee 2.50, VS Data ranged 0.70, melee 2.50 against a Land Raider',
      ],
      'space-marines.command-squad': [
        'BSData ranged 0.52, melee 2.44, VS Data ranged 0.52, melee 2.89 against Intercessors',
        'BSData ranged 0.13, melee 0.65, VS Data ranged 0.13, melee 0.76 against a Land Raider',
      ],
      'space-marines.company-veterans-on-bikes': [
        'BSData ranged 0.64, melee 0.44, VS Data ranged 0.49, melee 0.89 against Intercessors',
        'BSData ranged 0.17, melee 0.15, VS Data ranged 0.14, melee 0.30 against a Land Raider',
      ],
      'space-marines.land-raider-prometheus': [
        'BSData ranged 8.00, melee 0.67, VS Data ranged 6.98, melee 0.67 against Intercessors',
        'BSData ranged 3.33, melee 0.17, VS Data ranged 2.04, melee 0.17 against a Land Raider',
      ],
      'space-marines.land-speeder-storm': [
        'BSData ranged 1.81, melee 0.00, VS Data ranged 1.81, melee 0.22 against Intercessors',
        'BSData ranged 0.40, melee 0.00, VS Data ranged 0.40, melee 0.06 against a Land Raider',
      ],
      'space-marines.land-speeder-tornado': [
        'BSData ranged 2.94, melee 0.22, VS Data ranged 2.58, melee 0.22 against Intercessors',
        'BSData ranged 1.96, melee 0.06, VS Data ranged 0.94, melee 0.06 against a Land Raider',
      ],
      'space-marines.librarian-on-bike': [
        'BSData ranged 2.10, melee 1.43, VS Data ranged 0.25, melee 1.43 against Intercessors',
        'BSData ranged 0.85, melee 0.30, VS Data ranged 0.07, melee 0.30 against a Land Raider',
      ],
      'space-marines.mortis-dreadnought': [
        'BSData ranged 2.67, melee 0.74, VS Data ranged 3.74, melee 0.74 against Intercessors',
        'BSData ranged 1.33, melee 0.09, VS Data ranged 1.02, melee 0.09 against a Land Raider',
      ],
      'space-marines.vindicator-laser-destroyer': [
        'BSData ranged 3.33, melee 0.33, VS Data ranged 3.48, melee 0.33 against Intercessors',
        'BSData ranged 7.01, melee 0.04, VS Data ranged 7.04, melee 0.04 against a Land Raider',
      ],
    }),
    why: 'the Space Marines Faction Pack gives these Legends datasheets their starting equipment, which VS Data starts them on, so their damage differs from BSData’s default loadout',
  },
  {
    check: 'simulator',
    ...reviewed({
      'orks.grot-mega-tank': [
        'BSData ranged 2.17, melee 0.33, VS Data ranged 2.83, melee 0.33 against Intercessors',
        'BSData ranged 0.31, melee 0.08, VS Data ranged 0.48, melee 0.08 against a Land Raider',
      ],
      'orks.kill-tank': [
        'BSData ranged 2.33, melee 4.72, VS Data ranged 2.50, melee 4.72 against Intercessors',
        'BSData ranged 2.86, melee 1.33, VS Data ranged 2.88, melee 1.33 against a Land Raider',
      ],
      'space-marines.centurion-assault-squad': [
        'BSData ranged 3.72, melee 7.41, VS Data ranged 4.47, melee 7.41 against Intercessors',
        'BSData ranged 0.87, melee 7.36, VS Data ranged 1.07, melee 7.36 against a Land Raider',
      ],
      'space-marines.predator-annihilator': [
        'BSData ranged 1.08, melee 0.33, VS Data ranged 2.93, melee 0.33 against Intercessors',
        'BSData ranged 2.11, melee 0.04, VS Data ranged 4.47, melee 0.04 against a Land Raider',
      ],
      'space-marines.predator-destructor': [
        'BSData ranged 2.37, melee 0.33, VS Data ranged 4.59, melee 0.33 against Intercessors',
        'BSData ranged 0.89, melee 0.04, VS Data ranged 3.11, melee 0.04 against a Land Raider',
      ],
      // Its melee is the Armoured Hull VS Data prints and BSData doesn't, as the wargear ruling reads.
      'space-marines.tarantula-sentry-battery': [
        'BSData ranged 0.00, melee 0.00, VS Data ranged 1.25, melee 0.02 against Intercessors',
        'BSData ranged 0.00, melee 0.00, VS Data ranged 0.28, melee 0.00 against a Land Raider',
      ],
      // Its two combi-weapons fire the lines VS Data prints for them, which BSData's tree has no profile of.
      'space-marines.terrax-pattern-termite': [
        'BSData ranged 4.36, melee 3.33, VS Data ranged 5.97, melee 3.33 against Intercessors',
        'BSData ranged 3.11, melee 4.95, VS Data ranged 4.14, melee 4.95 against a Land Raider',
      ],
    }),
    why: 'the app (build 995) gives these Legends datasheets their starting equipment, which VS Data starts them on, so their damage differs from BSData’s default loadout',
  },
  {
    check: 'simulator',
    ...reviewed({
      'space-wolves.wolf-guard-pack-leader': [
        'BSData ranged 0.07, melee 0.17, VS Data ranged 0.15, melee 0.17 against Intercessors',
        'BSData ranged 0.02, melee 0.04, VS Data ranged 0.04, melee 0.04 against a Land Raider',
      ],
      'space-wolves.wolf-guard-pack-leader-in-terminator-armour': [
        'BSData ranged 1.07, melee 0.00, VS Data ranged 0.15, melee 0.89 against Intercessors',
        'BSData ranged 0.78, melee 0.00, VS Data ranged 0.04, melee 0.22 against a Land Raider',
      ],
      'space-wolves.wolf-guard-pack-leader-with-jump-pack': [
        'BSData ranged 0.07, melee 0.22, VS Data ranged 0.07, melee 0.44 against Intercessors',
        'BSData ranged 0.02, melee 0.06, VS Data ranged 0.02, melee 0.15 against a Land Raider',
      ],
    }),
    why: 'the Space Wolves Faction Pack gives each Wolf Guard Pack Leader its starting equipment, which VS Data starts it on, so its damage differs from BSData’s default loadout',
  },
  // The three Wolf Guard Pack Leaders against the Space Wolves Faction Pack v1.3 (pages 30 to 35), V6 on
  // richardsolomou-hedge#186: VS Data types each sheet as printed; BSData's default loadouts carry a storm shield.
  {
    check: 'wargear counts',
    ...reviewed({ 'space-wolves.wolf-guard-pack-leader': ['twin-lightning-claws: BSData up to 2, VS Data up to 1 at 1'] }),
    why: 'the Space Wolves Faction Pack lets the Wolf Guard Pack Leader replace its bolt pistol and boltgun with 1 twin lightning claws and keeps them out of its two-weapon list, as VS Data types it; BSData allows two',
  },
  {
    check: 'wargear',
    ...reviewed({
      'space-wolves.wolf-guard-pack-leader-with-jump-pack': ['only BSData offers close-combat-weapon', 'only BSData offers boltgun'],
      'space-wolves.wolf-guard-pack-leader-in-terminator-armour': [
        'only VS Data offers power-weapon',
        'only VS Data offers twin-lightning-claws',
      ],
    }),
    why: 'the Space Wolves Faction Pack equips the Pack Leader with Jump Pack with a bolt pistol and an Astartes chainsword and prints no close combat weapon or boltgun on its sheet, and equips the Pack Leader in Terminator Armour with a storm bolter and a power weapon, either swappable for 1 twin lightning claws, as VS Data types them',
  },
  ruledItems(
    'the Space Wolves Faction Pack starts no Wolf Guard Pack Leader with a storm shield, so VS Data gives the shield’s 4+ invulnerable save, or W 4 in Terminator Armour, only to a Pack Leader that takes it, where BSData’s default loadout carries one; and VS Data reads the Terminator Armour sheet’s printed 4+ invulnerable save into its profile, not as an ability',
    {
      'space-wolves.wolf-guard-pack-leader': ['invulnerable save: BSData 4+, VS Data none'],
      'space-wolves.wolf-guard-pack-leader-with-jump-pack': ['invulnerable save: BSData 4+, VS Data none'],
      'space-wolves.wolf-guard-pack-leader-in-terminator-armour': [
        'Wolf Guard Pack Leader in Terminator Armour W: BSData 4, VS Data 3',
        'no VS build reaches invulnerablesave',
      ],
    },
  ),
  // The four last copies the picker held out, against their faction packs (lane E of richardsolomou-hedge#189): VS Data
  // types each sheet as printed.
  {
    check: 'wargear',
    ...reviewed({
      'chaos-space-marines.chaos-lord-on-steed-of-slaanesh': ['only VS Data offers combi-bolter', 'only VS Data offers combi-weapon'],
      'aeldari-2.corsair-cloud-dancer-band': ['only VS Data offers scatter-laser'],
    }),
    why: 'the Chaos Space Marines Faction Pack v1.3 (pages 68 and 69) lets the Chaos Lord on Steed of Slaanesh swap its bolt pistol for a combi-bolter or a combi-weapon, and the Aeldari Faction Pack v1.4 (pages 45 and 46) lets any Corsair Cloud Dancer swap its twin shuriken catapult for a scatter laser, as VS Data types them',
  },
  {
    check: 'keywords',
    ...reviewed({
      'grey-knights.servitors': [
        'BSData adeptusmechanicus,cultmechanicus,imperium,infantry,servitors, VS Data greyknights,imperium,infantry,servitors',
      ],
      'aeldari-2.corsair-cloud-dancer-band': [
        'BSData aeldari,anhrathe,corsairclouddancerband,grenades,mounted, VS Data aeldari,anhrathe,asuryani,corsairclouddancerband,grenades,mounted',
      ],
      'aeldari-2.corsair-reaver-band': [
        'BSData aeldari,anhrathe,corsairreaverband,grenades,infantry, VS Data aeldari,anhrathe,asuryani,corsairreaverband,grenades,infantry',
      ],
    }),
    why: 'the Grey Knights Faction Pack v1.2 (pages 19 and 20) prints the Servitors with the Grey Knights faction keyword and no Adeptus Mechanicus one, and the Aeldari Faction Pack v1.4 (pages 45 and 46, 57 and 58) prints both Corsair bands with the Asuryani faction keyword, as VS Data types them',
  },
  {
    check: 'sizes',
    ...reviewed({
      'aeldari-2.corsair-cloud-dancer-band': ['BSData 3/4/5/6, VS Data 3/4/5/6/7'],
      'aeldari-2.corsair-reaver-band': ['BSData 5/6/7/8/9/10, VS Data 5/6/7/8/9/10/11'],
    }),
    why: 'the Aeldari Faction Pack v1.4 fields up to 1 Felarch beside 3 to 6 Corsair Cloud Dancers (pages 45 and 46) and beside 5 to 10 Corsair Reavers (pages 57 and 58), as VS Data types them',
  },
  {
    check: 'wargear counts',
    ...reviewed({ 'aeldari-2.corsair-reaver-band': ['spar-glaive: BSData up to 1, VS Data up to 11 at 11'] }),
    why: 'the Aeldari Faction Pack v1.4 (pages 57 and 58) lets any number of Corsair Reaver Band models swap their Corsair firearm for a spar-glaive, as VS Data types it',
  },
  {
    check: 'simulator',
    ...reviewed({
      'aeldari-2.wasp-assault-walker': [
        'BSData ranged 1.67, melee 0.33, VS Data ranged 2.33, melee 0.33 against Intercessors',
        'BSData ranged 0.28, melee 0.06, VS Data ranged 0.39, melee 0.06 against a Land Raider',
      ],
      'aeldari-2.wraithseer': [
        'BSData ranged 1.64, melee 2.50, VS Data ranged 0.88, melee 2.50 against Intercessors',
        'BSData ranged 1.22, melee 1.00, VS Data ranged 0.19, melee 1.00 against a Land Raider',
      ],
      'astra-militarum.malcador-annihilator': [
        'BSData ranged 6.43, melee 0.67, VS Data ranged 6.91, melee 0.67 against Intercessors',
        'BSData ranged 6.68, melee 0.17, VS Data ranged 6.48, melee 0.17 against a Land Raider',
      ],
      'astra-militarum.malcador-infernus': [
        'BSData ranged 6.07, melee 0.67, VS Data ranged 4.62, melee 0.67 against Intercessors',
        'BSData ranged 1.53, melee 0.17, VS Data ranged 1.17, melee 0.17 against a Land Raider',
      ],
      'chaos-space-marines.chaos-lord-on-steed-of-slaanesh': [
        'BSData ranged 0.93, melee 1.16, VS Data ranged 0.09, melee 1.16 against Intercessors',
        'BSData ranged 0.37, melee 0.40, VS Data ranged 0.02, melee 0.40 against a Land Raider',
      ],
      'dark-angels.deathwing-strikemaster': [
        'BSData ranged 0.19, melee 0.00, VS Data ranged 0.19, melee 2.78 against Intercessors',
        'BSData ranged 0.05, melee 0.00, VS Data ranged 0.05, melee 0.69 against a Land Raider',
      ],
      'imperial-agents.veteran-bike-squad': [
        'BSData ranged 0.74, melee 0.44, VS Data ranged 0.74, melee 0.67 against Intercessors',
        'BSData ranged 0.20, melee 0.11, VS Data ranged 0.20, melee 0.17 against a Land Raider',
      ],
      'tau-empire.xv9-hazard-battlesuits': [
        'BSData ranged 1.21, melee 0.17, VS Data ranged 1.11, melee 0.17 against Intercessors',
        'BSData ranged 0.97, melee 0.03, VS Data ranged 0.59, melee 0.03 against a Land Raider',
      ],
      'unaligned-forces.bastion': [
        'BSData ranged 0.00, melee 0.00, VS Data ranged 3.96, melee 0.00 against Intercessors',
        'BSData ranged 0.00, melee 0.00, VS Data ranged 0.89, melee 0.00 against a Land Raider',
      ],
    }),
    why: 'each book’s Faction Pack gives these Legends datasheets their starting equipment, which VS Data starts them on, so their damage differs from BSData’s default loadout',
  },
  {
    check: 'simulator',
    // Strength tells only against a Land Raider's Toughness, and only these melee profiles differ.
    ...reviewed({
      'chaos-daemons.giant-chaos-spawn': ['BSData ranged 0.00, melee 2.11, VS Data ranged 0.00, melee 1.41 against a Land Raider'],
      'chaos-daemons.spined-chaos-beast': ['BSData ranged 0.00, melee 4.00, VS Data ranged 0.00, melee 3.00 against a Land Raider'],
    }),
    why: 'the Chaos Daemons Faction Pack prints a lower melee Strength for the Giant Chaos Spawn and the Spined Chaos Beast than BSData, which VS Data follows',
  },
  {
    check: 'keywords',
    units: new Set([
      'chaos-space-marines.blood-slaughterer',
      'chaos-space-marines.chaos-deimos-predator',
      'chaos-space-marines.dreadclaw-drop-pod',
      'chaos-space-marines.greater-brass-scorpion',
      'chaos-space-marines.kharybdis-assault-claw',
      'orks.mekboy-workshop',
      'space-marines.cerberus',
      'space-marines.deathstorm-drop-pod',
      'space-marines.deimos-predator',
      'space-marines.dreadnought-drop-pod',
      'space-marines.falchion',
      'space-marines.fellblade',
      'space-marines.hunter',
      'space-marines.kratos',
      'space-marines.land-raider-achilles',
      'space-marines.land-raider-excelsior',
      'space-marines.land-raider-helios',
      'space-marines.land-raider-prometheus',
      'space-marines.land-raider-proteus',
      'space-marines.rapier-carrier',
      'space-marines.relic-razorback',
      'space-marines.rhino-primaris',
      'space-marines.sicaran-arcus',
      'space-marines.sicaran-omega',
      'space-marines.sicaran-punisher',
      'space-marines.sicaran-venator',
      'space-marines.spartan',
      'space-marines.stalker',
      'space-marines.terminus-ultra',
      'space-marines.terrax-pattern-termite',
      'space-marines.thunderfire-cannon',
      'space-marines.typhon',
      'space-marines.vindicator',
      'space-marines.vindicator-laser-destroyer',
      'space-marines.whirlwind',
      'space-marines.whirlwind-scorpius',
    ]),
    // FRAME and nothing else: a datasheet that also differs on another keyword, or has FRAME on both sides, stays a difference.
    detail: (detail) => onlyKeywordsAdded(detail, ['frame']),
    why: 'the Core Rules (p. 62), the Faction Packs and the app (build 995) give these vehicles FRAME, which VS Data prints and BSData leaves off',
  },
  {
    check: 'enhancements',
    units: new Set(['space-marines.attack-bike-squad', 'space-marines.bike-squad', 'space-marines.company-veterans-on-bikes']),
    detail: /^Stormlance Task Force: only VS Data superchargedengines$/,
    why: 'the app (build 995) lets ADEPTUS ASTARTES MOUNTED units take Supercharged Engines, which VS Data offers these Legends bikes and BSData does not',
  },
  // Wave L2 of the Legends parity (#2007): each row settles only the exact differences its review read off the app's
  // (build 995) cards, so a difference that moves, or a new one, stays a difference.
  {
    check: 'keywords',
    ...reviewed({
      'adepta-sororitas.repressor': [
        'BSData adeptasororitas,dedicatedtransport,frame,imperium,repressor,smoke,sororitasrhino,transport,vehicle, VS Data adeptasororitas,dedicatedtransport,frame,imperium,repressor,smoke,transport,vehicle',
      ],
      'adeptus-mechanicus.terrax-pattern-termite': [
        'BSData dedicatedtransport,frame,imperium,terraxpatterntermite,transport,vehicle, VS Data adeptusmechanicus,dedicatedtransport,imperium,terraxpatterntermite,transport,vehicle',
      ],
      'aeldari-2.firestorm': ['BSData aeldari,asuryani,firestorm,fly,vehicle, VS Data aeldari,firestorm,fly,vehicle'],
      'astra-militarum.arkurian-stormhammer': [
        'BSData arkurianstormhammer,astramilitarum,frame,imperium,titanic,vehicle, VS Data arkurianstormhammer,astramilitarum,frame,imperium,smoke,titanic,vehicle',
      ],
      'astra-militarum.dominus-armoured-siege-bombard': [
        'BSData astramilitarum,dominusarmouredsiegebombard,frame,smoke,titanic,vehicle, VS Data astramilitarum,dominusarmouredsiegebombard,frame,imperium,smoke,titanic,vehicle',
      ],
      'astra-militarum.valdor': [
        'BSData astramilitarum,frame,smoke,titanic,valdor,vehicle, VS Data astramilitarum,frame,imperium,smoke,titanic,valdor,vehicle',
      ],
      'astra-militarum.vendetta-gunship': [
        'BSData fly,imperium,transport,vehicle,vendettagunship, VS Data astramilitarum,fly,imperium,transport,vehicle,vendettagunship',
      ],
      'astra-militarum.ciaphas-cain': [
        'BSData astramilitarum,character,ciaphascain,commissar,epichero,imperium,infantry,officer, VS Data astramilitarum,character,commissar,epichero,imperium,infantry,officer',
      ],
      'astra-militarum.malcador-infernus': [
        'BSData astramilitarum,frame,imperium,malcador,smoke,squadron,vehicle, VS Data astramilitarum,frame,imperium,smoke,squadron,vehicle',
      ],
      'astra-militarum.medusa-carriage-battery': [
        'BSData artillery,astramilitarum,grenades,imperium,infantry,medusacarriagebattery,regiment,vehicle, VS Data artillery,astramilitarum,grenades,imperium,infantry,medusacarriagebattery,regiment',
      ],
    }),
    why: 'the app (build 995) prints these keyword rows: the Repressor without SORORITAS RHINO, the Adeptus Mechanicus Termite with its faction keyword and without FRAME, the Firestorm under AELDARI alone, the Stormhammer with SMOKE, the Dominus and Valdor with IMPERIUM, the Vendetta with ASTRA MILITARUM, Ciaphas Cain and the Malcador Infernus without BSData’s extra name keywords, and the Medusa battery without VEHICLE',
  },
  {
    check: 'keywords',
    ...reviewed({
      'chaos-space-marines.chaos-thunderhawk': [
        'BSData aircraft,chaos,deathguard,fly,nurgle,thunderhawk,titanic,transport,vehicle, VS Data aircraft,chaos,deathguard,fly,thunderhawk,titanic,transport,vehicle',
        'BSData aircraft,chaos,fly,thousandsons,thunderhawk,titanic,transport,tzeentch,vehicle, VS Data aircraft,chaos,fly,thousandsons,thunderhawk,titanic,transport,vehicle',
        'BSData aircraft,chaos,fly,khorne,thunderhawk,titanic,transport,vehicle,worldeaters, VS Data aircraft,chaos,fly,thunderhawk,titanic,transport,vehicle,worldeaters',
      ],
      'chaos-space-marines.hell-blade': [
        'BSData aircraft,chaos,deathguard,fly,hellblade,nurgle,vehicle, VS Data aircraft,chaos,fly,hellblade,hereticastartes,vehicle',
        'BSData aircraft,chaos,fly,hellblade,thousandsons,tzeentch,vehicle, VS Data aircraft,chaos,fly,hellblade,hereticastartes,vehicle',
        'BSData aircraft,chaos,fly,hellblade,khorne,vehicle,worldeaters, VS Data aircraft,chaos,fly,hellblade,hereticastartes,vehicle',
      ],
      'chaos-space-marines.hell-talon': [
        'BSData aircraft,chaos,deathguard,fly,helltalon,nurgle,vehicle, VS Data aircraft,chaos,fly,helltalon,hereticastartes,vehicle',
        'BSData aircraft,chaos,fly,helltalon,thousandsons,tzeentch,vehicle, VS Data aircraft,chaos,fly,helltalon,hereticastartes,vehicle',
        'BSData aircraft,chaos,fly,helltalon,khorne,vehicle,worldeaters, VS Data aircraft,chaos,fly,helltalon,hereticastartes,vehicle',
      ],
      'chaos-space-marines.sorcerer-on-steed-of-slaanesh': [
        'BSData chaos,character,grenades,hereticastartes,mounted,psyker,slaanesh,sorcerer,steedofslaanesh, VS Data chaos,character,grenades,hereticastartes,mounted,slaanesh,sorcerer,steedofslaanesh',
      ],
    }),
    why: 'the app (build 995) gives the Chaos Thunderhawk the Legion’s faction keyword in place of HERETIC ASTARTES without the god mark BSData adds, prints the Hell Blade and Hell Talon as HERETIC ASTARTES sheets, whose Legion copies its Unit Options leave out, and prints no PSYKER in the Sorcerer on Steed of Slaanesh’s keyword row',
  },
  {
    check: 'keywords',
    ...reviewed({
      'drukhari.beastmaster': [
        'BSData aeldari,beast,beastmaster,character,drukhari,fly,mounted, VS Data aeldari,beastmaster,beasts,character,drukhari,fly,mounted',
      ],
      'necrons.canoptek-acanthrites': ['BSData acanthrites,beast,canoptek,fly,necrons, VS Data acanthrites,beasts,canoptek,fly,necrons'],
      'chaos-space-marines.renegade-ogryn-beast-handler': [
        'BSData beast,chaos,damned,hereticastartes,renegadeogrynbeasthandler, VS Data beasts,chaos,damned,hereticastartes,renegadeogrynbeasthandler',
      ],
      'orks.warboss-on-warbike': [
        'BSData character,explosives,mounted,orks,speedfreeks,warboss, VS Data character,explosives,mounted,orks,speedfreeks',
      ],
      'space-marines.hammerfall-bunker': [
        'BSData adeptusastartes,fortification,frame,hammerfallbunker,imperium, VS Data adeptusastartes,fortification,frame,hammerfallbunker,imperium,vehicle',
      ],
      'space-marines.scout-bike-squad': [
        'BSData adeptusastartes,grenades,imperium,mounted,scoutbikesquad,smoke, VS Data adeptusastartes,explosives,imperium,mounted,scoutbikesquad,smoke',
      ],
      'space-marines.sicaran': [
        'BSData adeptusastartes,imperium,sicaranbattletank,smoke,vehicle, VS Data adeptusastartes,frame,imperium,smoke,vehicle',
      ],
      'space-marines.venerable-dreadnought': [
        'BSData adeptusastartes,dreadnought,imperium,smoke,vehicle,venerable,walker, VS Data adeptusastartes,dreadnought,imperium,smoke,vehicle,walker',
      ],
    }),
    why: 'the app (build 995) spells BEASTS in the plural on the Beastmaster, the Acanthrites and the Beast Handler, gives the Warboss on Warbike no WARBOSS, the Hammerfall Bunker VEHICLE, the Scout Bike Squad EXPLOSIVES in place of GRENADES, the Sicaran FRAME in place of SICARAN BATTLE TANK, and the Venerable Dreadnought no VENERABLE, as the Game Datacards cards print them too',
  },
  {
    check: 'keywords',
    ...reviewed({
      'blood-angels.death-company-marines-with-boltguns-and-jump-packs': [
        'BSData adeptusastartes,bloodangels,deathcompany,deathcompanymarineswithboltgunsandjumppacks,grenades,imperium,infantry, VS Data adeptusastartes,bloodangels,deathcompany,deathcompanymarineswithboltgunsandjumppacks,fly,grenades,imperium,infantry,jumppack',
      ],
      'space-marines.centurion-assault-squad': [
        'BSData adeptusastartes,centurion,centurionassaultsquad,explosives,imperium,infantry, VS Data adeptusastartes,centurion,centurionassaultsquad,imperium,infantry',
        'BSData keywords change with Centurion Bolters (-explosives), Centurion Assault Launchers (+grenades)',
      ],
    }),
    why: 'the app (build 995) gives the jump-pack Death Company FLY and JUMP PACK, and the Centurion Assault Squad no EXPLOSIVES on its keyword row and no GRENADES from its Centurion Assault Launchers, as the Game Datacards card prints it',
  },
  {
    check: 'keywords',
    ...reviewed({
      'blood-angels.furioso-dreadnought': [
        'BSData adeptusastartes,bloodangels,dreadnought,furiosodreadnought,imperium,smoke,vehicle,walker, VS Data adeptusastartes,bloodangels,dreadnought,furiosodreadnought,imperium,vehicle,walker',
      ],
    }),
    // The card conflicts with itself: its Magna-grapple option takes SMOKE away, which only a sheet that has it could lose.
    why: 'the Furioso Dreadnought’s keyword row in the app (build 995) has no SMOKE, which VS Data follows, though the card’s Magna-grapple option still removes SMOKE; the card’s conflict stands until the app settles it',
  },
  {
    check: 'sizes',
    ...reviewed({
      'astra-militarum.death-korps-grenadier-squad': ['BSData 10, VS Data 9/10'],
      'chaos-space-marines.renegade-ogryn-beast-handler': ['BSData 4/5/6/7, VS Data 4'],
      'space-marines.bike-squad': ['BSData 3/4/5/6, VS Data 3/4/5/6/7'],
    }),
    why: 'the app (build 995) fields the Grenadier Squad as 9 models with its Heavy Weapons Team or 10 without, the Beast Handler as 1 Pack Master and 3 Hounds where BSData allows 4 to 7 models, and the Bike Squad as up to 5 Bikers, a Sergeant and an optional Attack Bike',
  },
  {
    check: 'wargear',
    ...reviewed({
      'astra-militarum.death-korps-grenadier-squad': ['only BSData offers heavy-flamer'],
    }),
    why: 'VS Data gives the Heavy Weapons Team’s heavy flamer at 9 models, where the team is fielded, and reach is read at the largest size, 10, which leaves it out',
  },
  {
    check: 'wargear',
    ...reviewed({
      'blood-angels.death-company-marines-with-boltguns-and-jump-packs': [
        'only VS Data offers hand-flamer',
        'only VS Data offers inferno-pistol',
        'only VS Data offers plasma-pistol',
        'only VS Data offers power-fist',
        'only VS Data offers power-weapon',
      ],
      'space-marines.assault-squad': ['only VS Data offers close-combat-weapon'],
      'space-marines.assault-squad-with-jump-packs': ['only VS Data offers close-combat-weapon'],
      'space-marines.command-squad': ['only VS Data offers twin-lightning-claws'],
      'space-marines.land-raider-achilles': [
        'only BSData offers heavy-bolter',
        'only BSData offers twin-heavy-bolter',
        'only BSData offers multi-melta',
        'only BSData offers twin-heavy-flamer',
      ],
      'space-marines.land-speeder-storm': ['only VS Data offers close-combat-weapon'],
      'space-marines.chaplain-venerable-dreadnought': ['only BSData offers armoured-feet'],
      'space-marines.tarantula-sentry-battery': ['only VS Data offers armoured-hull'],
      'space-marines.terrax-pattern-termite': ['only BSData offers storm-bolter', 'only VS Data offers combi-weapon'],
      'space-wolves.wolf-guard-battle-leader-on-thunderwolf': ['only VS Data offers storm-shield'],
      'space-wolves.wolf-lord-on-thunderwolf': ['only VS Data offers relic-shield'],
    }),
    why: 'VS Data takes the wargear the app (build 995) prints: the jump-pack Death Company’s pistol and melee swaps; the Assault Squads’ close combat weapons in their special-weapon bundles; the Command Squad Veterans’ twin lightning claws; the Achilles’ paired twin volkite culverins or twin multi-meltas without BSData’s other heavy weapons; the Land Speeder Storm’s close combat weapon; the Chaplain Venerable Dreadnought’s Armoured Feet as a profile no option or loadout names; the Tarantula’s Armoured Hull; the Termite’s two combi-weapons; and the Thunderwolf riders’ shield and close combat weapon bundles',
  },
  {
    check: 'wargear',
    ...reviewed({ 'space-wolves.wolf-guard-battle-leader-in-terminator-armour': ['only VS Data offers relic-shield'] }),
    why: 'the Space Wolves Faction Pack prints the Wolf Guard Battle Leader in Terminator Armour’s Relic Shield option and its W 6, which VS Data types and BSData lacks (U2 on richardsolomou-hedge#186)',
  },
  {
    check: 'wargear',
    ...reviewed({
      'space-marines.librarius-adept': [
        'only VS Data offers armour-of-faith',
        'only VS Data offers condemnatory-annihilation',
        'only VS Data offers inspirational-exemplar',
        'only VS Data offers remorseless-persecution',
        'only VS Data offers vehement-aggression',
        'only VS Data offers vengeful-exhortation',
        'only VS Data offers black-sword',
        'only VS Data offers pyre-pistol',
        'only VS Data offers pyreblaster',
      ],
    }),
    why: 'the Space Marines Faction Pack keeps PSYKER units out of Black Templars armies, so VS Data refuses the Librarius Adept a Black Templars list (`excludedUnits`) that BSData’s Black Templars book offers it in, and the Chapter option it opens only there is never taken (U2 on richardsolomou-hedge#186)',
  },
  {
    check: 'wargear',
    ...reviewed({
      'space-marines.champion-of-the-chapter': [
        'only VS Data offers armour-of-faith',
        'only VS Data offers condemnatory-annihilation',
        'only VS Data offers inspirational-exemplar',
        'only VS Data offers remorseless-persecution',
        'only VS Data offers vehement-aggression',
        'only VS Data offers vengeful-exhortation',
        'only VS Data offers black-sword',
        'only VS Data offers pyre-pistol',
        'only VS Data offers pyreblaster',
      ],
      'space-marines.venerable-battle-brother': [
        'only VS Data offers armour-of-faith',
        'only VS Data offers condemnatory-annihilation',
        'only VS Data offers inspirational-exemplar',
        'only VS Data offers remorseless-persecution',
        'only VS Data offers vehement-aggression',
        'only VS Data offers vengeful-exhortation',
      ],
      'chaos-daemons.daemonic-herald': [
        'only VS Data offers diseased-claws-and-teeth',
        'only VS Data offers foul-balesword',
        'only VS Data offers tiny-balesword',
        'only VS Data offers tiny-corrupted-staff',
        'only VS Data offers deaths-heads',
        'only VS Data offers disgusting-sneezes',
        'only VS Data offers arcane-fireball',
      ],
      'chaos-daemons.daemonic-charioteer': [
        'only VS Data offers attendants-hellblades',
        'only VS Data offers blade-of-blood',
        'only VS Data offers juggernauts-bladed-horn',
        'only VS Data offers acidic-maw',
        'only VS Data offers diseased-claws-and-teeth',
        'only VS Data offers foul-balesword',
        'only VS Data offers foul-mouthparts',
        'only VS Data offers tiny-balesword',
        'only VS Data offers tiny-corrupted-staff',
        'only VS Data offers close-combat-weapon',
        'only VS Data offers screamer-bites',
        'only VS Data offers deaths-heads',
        'only VS Data offers disgusting-sneezes',
        'only VS Data offers arcane-fireball',
      ],
      'chaos-daemons.immortal-champion': [
        'only VS Data offers blade-of-blood',
        'only VS Data offers diseased-claws-and-teeth',
        'only VS Data offers foul-balesword',
        'only VS Data offers tiny-balesword',
        'only VS Data offers tiny-corrupted-staff',
        'only VS Data offers close-combat-weapon',
        'only VS Data offers deaths-heads',
        'only VS Data offers disgusting-sneezes',
        'only VS Data offers arcane-fireball',
      ],
      ...Object.fromEntries(
        ['tyranids.macro-organism', 'tyranids.node-organism', 'tyranids.prime-organism'].map((unit) => [
          unit,
          [
            'only VS Data offers synaptic-senses',
            'only VS Data offers psychic-terror',
            'only VS Data offers psychic-overload',
            'only VS Data offers psychic-scream',
            'only VS Data offers psychoclastic-torrent',
          ],
        ]),
      ),
      'tau-empire.heavy-gun-drones': ['only VS Data offers markerlight'],
    }),
    why: 'VS Data stands where it offers a Crucible or Legends unit more than BSData, as no printed source in reach settles either side: the Black Templars vows and wargear, the patron weapons and Arcane Fireball of the Daemonic Herald, the Daemonic Charioteer and the Immortal Champion, the organisms’ Synaptic Senses and psychic powers, and the Heavy Gun Drones’ markerlight (the conductor’s ruling on richardsolomou-hedge#186)',
  },
  {
    check: 'wargear',
    ...reviewed({ 'death-guard.tri-lobe-vectors': ['only BSData offers warlord'] }),
    why: 'BSData links the Warlord entry inside each Tri-lobe Vector, so its wargear reads the role as an option; VS Data offers the unit the Warlord role, and the warlord check agrees (U3 on richardsolomou-hedge#186)',
  },
  {
    check: 'keywords',
    ...reviewed({
      'space-marines.venerable-battle-brother': ['BSData keywords change with Black Templars (+blacktemplars)'],
    }),
    why: 'VS Data gives a Venerable Battle-Brother BLACK TEMPLARS from its Black Templars army, not from the Chapter option BSData adds it through (the conductor’s ruling on richardsolomou-hedge#186)',
  },
  {
    check: 'keywords',
    ...reviewed({
      'chaos-daemons.daemonic-charioteer': [
        'BSData keywords change with Daemon of Change (+scintillatinglegions +tzeentch -legionsofexcess -slaanesh)',
      ],
    }),
    why: 'both sides swap SLAANESH and LEGIONS OF EXCESS for TZEENTCH and SCINTILLATING LEGIONS, as with the Daemonic Herald; VS Data also gives the Charioteer FLY, as the Daemon of Change rule does a DAEMONIC CHARIOTEER, which BSData leaves off (vs-data#397, U2 on richardsolomou-hedge#186)',
  },
  {
    check: 'wargear counts',
    ...reviewed({
      'space-marines.assault-squad': ['eviscerator: BSData up to 1, VS Data up to 2 at 10'],
      'space-marines.assault-squad-with-jump-packs': ['eviscerator: BSData up to 1, VS Data up to 2 at 10'],
      'space-marines.terrax-pattern-termite': ['twin-volkite-charger: BSData up to 1, VS Data up to 2 at 1'],
    }),
    why: 'the app (build 995) gives the Assault Squads one eviscerator per 5 models and swaps the Termite’s two combi-weapons for two twin volkite chargers',
  },
  // The last Legends wave of #2007, on VS Data v0.18.40: each row settles only the exact difference its review read.
  {
    check: 'keywords',
    ...reviewed({
      'blood-angels.death-company-dreadnought-with-magna-grapple': [
        'BSData adeptusastartes,bloodangels,deathcompany,deathcompanydreadnought,dreadnought,imperium,vehicle,walker, VS Data adeptusastartes,bloodangels,deathcompanydreadnought,dreadnought,imperium,vehicle,walker',
      ],
      'death-guard.terrax-pattern-termite': [
        'BSData chaos,dedicatedtransport,nurgle,terraxpatterntermite,transport,vehicle, VS Data chaos,deathguard,dedicatedtransport,nurgle,terraxpatterntermite,transport,vehicle',
      ],
    }),
    why: 'the Magna-Grapple Dreadnought’s Legends keyword row has no DEATH COMPANY, which BSData adds; and VS Data gives the Death Guard Termite, a Horus Heresy copy BSData leaves without a faction keyword, its book’s DEATH GUARD (VS Data DECISIONS, “A copy with no faction keyword”)',
  },
  {
    check: 'wargear',
    ...reviewed({
      'space-marines.librarian-on-bike': ['only BSData offers smite'],
      'tau-empire.great-knarloc': ['only BSData offers kroot-bolt-thrower-and-kroot-rifle'],
    }),
    why: 'the Librarian on Bike’s Smite profile is one neither its composition nor any option gives, which VS Data leaves unlinked as printed (VS Data DECISIONS, “three sheets that contradict themselves”); and VS Data takes the Great Knarloc’s bolt thrower and rifle as the two pieces of wargear they are, where BSData bundles them as one',
  },
  // Imperium: the MFM 1.7 errata (Warhammer Community rules updates, v1.7 of 9 December 2026), which VS Data reads and
  // BSData doesn't yet.
  {
    check: 'keywords',
    units: new Set(ACASTUS_KNIGHTS),
    // CHARACTER and nothing else, so any other keyword difference stays one.
    detail: (detail) => onlyKeywordsAdded(detail, ['character']),
    why: 'the v1.7 Imperial Knights and Chaos Knights errata add CHARACTER to the Acastus Knights Asterius and Porphyrion, with A Class of Their Own, so they take no Enhancement, which VS Data prints',
  },
  {
    check: 'warlord',
    units: new Set(ACASTUS_KNIGHTS),
    detail: /^BSData withholds it, VS Data offers it$/,
    why: 'a CHARACTER may be the Warlord, and the v1.7 errata make the Acastus Knights CHARACTERs',
  },
  {
    check: 'keywords',
    units: new Set(['astra-militarum.commissar-graves', 'astra-militarum.commissar-yarrick']),
    detail: (detail) => onlyKeywordsAdded(detail, ['commissar']),
    why: 'the v1.7 Astra Militarum errata add COMMISSAR to Commissar Graves and Commissar Yarrick, which VS Data prints',
  },
  {
    check: 'keywords',
    units: new Set(['space-marines.kaius-konorius']),
    detail: (detail) => onlyKeywordsAdded(detail, ['imperium']),
    why: 'the v1.7 Space Marines errata add IMPERIUM to Kaius Konorius, which VS Data prints',
  },
  {
    check: 'wargear counts',
    units: new Set(['deathwatch.talonstrike-kill-team']),
    detail: /^plasma-exterminators: BSData up to 4, VS Data up to 5 at 10$/,
    why: 'the v1.7 Deathwatch errata field 5 Heavy Intercessors with Jump Packs, 4 Intercessors and a Sergeant, as VS Data does, and each Heavy Intercessor may take plasma exterminators; BSData still fields 4 Heavy Intercessors',
  },
  {
    check: 'simulator',
    ...reviewed({
      'deathwatch.talonstrike-kill-team': [
        'BSData ranged 8.28, melee 5.32, VS Data ranged 9.01, melee 4.99 against Intercessors',
        'BSData ranged 2.67, melee 1.11, VS Data ranged 3.24, melee 1.02 against a Land Raider',
      ],
    }),
    why: 'the v1.7 composition fields a fifth Heavy Intercessor, with assault bolters and ceramite fists, in place of an Intercessor, so the default unit’s damage differs from BSData’s',
  },
  // The Codex: Space Marines datasheet that replaced the Agents of the Imperium one, as Warhammer Community revealed it
  // (December 2026), which VS Data prints and BSData doesn't have yet.
  {
    check: 'keywords',
    units: new Set(['space-marines.damned-legionnaires']),
    detail:
      /^BSData agentsoftheimperium,damnedlegionaires,grenades,imperium,infantry,retinue, VS Data adeptusastartes,explosives,imperium,infantry,redacted$/,
    why: 'the Codex datasheet is an ADEPTUS ASTARTES unit with EXPLOSIVES and [REDACTED], no longer an Agents of the Imperium RETINUE',
  },
  {
    check: 'sizes',
    units: new Set(['space-marines.damned-legionnaires']),
    detail: /^BSData 5\/6\/7\/8\/9\/10, VS Data 10$/,
    why: 'the Codex datasheet fields 10 models',
  },
  {
    check: 'wargear',
    units: new Set(['space-marines.damned-legionnaires']),
    detail:
      /^only (BSData offers (close-combat-weapon|power-weapon|multi-melta|flamer)|VS Data offers (spectral-weapon|blazing-blade|legionnaire-banner))$/,
    why: 'the Codex datasheet arms Legionnaires with spectral weapons and offers the Sergeant a blazing blade and the unit a Legionnaire banner, in place of the old close combat weapons, power weapon, flamer and multi-melta',
  },
  {
    check: 'simulator',
    ...reviewed({
      'space-marines.damned-legionnaires': [
        'BSData ranged 0.37, melee 1.11, VS Data ranged 3.17, melee 8.34 against Intercessors',
        'BSData ranged 0.09, melee 0.28, VS Data ranged 0.70, melee 2.37 against a Land Raider',
      ],
    }),
    why: 'the Codex datasheet fields 10 models with its own weapons, so its damage differs from the old datasheet’s default unit in BSData',
  },
  // A VS pick fights on VS Data's lines alone, so where BSData misprints a datasheet, its catalogue pick fights on the
  // misprint and it doesn't.
  {
    check: 'simulator',
    ...reviewed({
      'chaos-space-marines.greater-blight-drone': [
        'BSData ranged 5.37, melee 0.00, VS Data ranged 4.41, melee 1.00 against Intercessors',
        'BSData ranged 2.46, melee 0.00, VS Data ranged 2.13, melee 0.33 against a Land Raider',
      ],
    }),
    why: 'BSData prints the Greater Blight Drone’s greater plague probe as a ranged weapon, so it shoots and never fights in melee; VS Data prints it as a melee weapon',
  },
  {
    check: 'simulator',
    ...reviewed({
      'tau-empire.battlesuit-veteran': [
        'BSData ranged 0.00, melee 0.00, VS Data ranged 0.00, melee 0.17 against Intercessors',
        'BSData ranged 0.00, melee 0.00, VS Data ranged 0.00, melee 0.04 against a Land Raider',
      ],
    }),
    why: 'BSData’s Battlesuit Veteran carries a close combat weapon its sheet never prints, so it fights with nothing; VS Data prints the profile',
  },
  {
    check: 'simulator',
    ...reviewed({
      'space-marines.ancient-on-bike': [
        'BSData ranged 0.25, melee 2.37, VS Data ranged 0.25, melee 0.56 against Intercessors',
        'BSData ranged 0.07, melee 0.89, VS Data ranged 0.07, melee 0.19 against a Land Raider',
      ],
    }),
    why: 'BSData’s default Ancient on Bike carries a power fist beside its chainsword, which the weapon search fights with; VS Data starts it on the chainsword alone',
  },
  {
    check: 'simulator',
    ...reviewed({
      'imperial-knights.knight-crusader': ['BSData ranged 9.90, melee 1.33, VS Data ranged 9.89, melee 1.33 against Intercessors'],
    }),
    why: 'the weapon search orders more than three weapons from the order each build lists them in, and BSData and VS Data list the Knight Crusader’s four guns differently, so the same profiles settle orders 0.01 apart',
  },
  // The app's build 1008 (2.9.0, 9 December 2026), which VS Data reads from rules-mfm-1-7-v0.1.1 and BSData doesn't yet.
  {
    check: 'wargear',
    ...reviewed({
      'grey-knights.champion-of-titan': ['only BSData offers warrior-strategist'],
      'grey-knights.dreadknight-champion': ['only BSData offers warrior-strategist'],
      'grey-knights.venerable-daemon-slayer': ['only BSData offers warrior-strategist'],
      'necrons.dynastic-conqueror': ['only BSData offers my-will-be-done'],
      'necrons.triarchal-overseer': ['only BSData offers my-will-be-done'],
    }),
    why: 'the v1.7 Grey Knights and Necrons errata replace Warrior Strategist and My Will Be Done with Tactical Leader, so VS Data offers neither as a Crucible ability (vs-data 44732d198f)',
  },
  {
    check: 'enhancements',
    ...reviewed(
      Object.fromEntries(
        ['tyranids.hive-tyrant', 'tyranids.neurotyrant', 'tyranids.tervigon', 'tyranids.winged-hive-tyrant'].map((unit) => [
          unit,
          ['Crusher Stampede: only BSData nullnodules'],
        ]),
      ),
    ),
    why: 'the v1.7 Tyranids errata replace Null Nodes with Enhanced Senses, which VS Data and the app (build 1008) no longer offer; BSData still does',
  },
  {
    check: 'keywords',
    units: new Set(['imperial-agents.watch-master']),
    detail: (detail) => onlyKeywordsAdded(detail, ['captain']),
    why: 'the app (build 1008) adds CAPTAIN to the Agents of the Imperium Watch Master, which the Deathwatch one already has in BSData',
  },
  {
    check: 'simulator',
    ...reviewed({
      'tyranids.harpy': [
        'BSData ranged 4.90, melee 1.33, VS Data ranged 4.43, melee 1.33 against Intercessors',
        'BSData ranged 1.54, melee 0.44, VS Data ranged 1.26, melee 0.44 against a Land Raider',
      ],
      'aeldari.wraithknight-with-ghostglaive': [
        'BSData ranged 0.00, melee 7.98, VS Data ranged 0.00, melee 8.58 against Intercessors',
        'BSData ranged 0.00, melee 8.38, VS Data ranged 0.00, melee 11.75 against a Land Raider',
      ],
      'black-templars.crusader-squad': ['BSData ranged 3.05, melee 5.30, VS Data ranged 3.05, melee 5.82 against Intercessors'],
    }),
    why: 'the app (build 1008) arms the Harpy with a single Stranglethorn cannon (4 attacks, BLAST 2) and the Wraithknight with one Titanic ghostglaive profile in place of Strike and Sweep, and gives Crusader Squad Initiates Knives and Fists (Strength 5) in place of a close combat weapon, as VS Data reads them',
  },
  {
    check: 'datasheet',
    units: new Set(['death-guard.plague-lord', 'death-guard.plague-sorcerer']),
    detail: /^characteristics or abilities differ/,
    delta: /^Plague (Lord|Sorcerer) (M: BSData 6", VS Data 5"|OC: BSData 2, VS Data 1)$/,
    why: 'Sickening Vitality’s 1" of Move and Unclean Icon’s 1 OC reach the unit the Crucible champion leads, while it leads, as their text and VS Data say; BSData’s modifiers add them to the champion’s own line',
  },
  {
    check: 'datasheet',
    units: new Set(['orks.big-mek-in-mega-armour']),
    detail: /^characteristics or abilities differ/,
    delta: /^invulnerable save: BSData 4\+\*, VS Data none$/,
    why: 'the Kustom Force Field’s 4+ invulnerable save is against ranged attacks only, which VS Data keeps in its typed effect; BSData prints it on the line, marked 4+*',
  },
  {
    check: 'datasheet',
    units: new Set(['tyranids.macro-organism', 'tyranids.prime-organism']),
    detail: /^characteristics or abilities differ/,
    delta: (item, unit) => saveInOptionRule(item, unit),
    why: 'VS Data gives these units’ invulnerable save in the rule of the option that grants it (Leader-beast), its `invulnerableSave`, and no line of their own; BSData prints it in the line’s InSv column, or a “-” there where no option grants one (U2 on richardsolomou-hedge#186)',
  },
  ruledItems(
    'BSData adds Sickening Vitality’s 1" Move and Unclean Icon’s 1 OC to the Tri-lobe Vector’s line whether or not it leads a unit, where its own text and VS Data’s give them only while it leads one (U3 on richardsolomou-hedge#186)',
    {
      'death-guard.tri-lobe-vectors': [
        'no VS build reaches Tri-lobe Vector:6"/6/3+/4/6+/1/40mm (VS builds show 5"/6/3+/4/6+/1/40mm)',
        'no VS build reaches Tri-lobe Vector:5"/6/3+/4/6+/2/40mm (VS builds show 5"/6/3+/4/6+/1/40mm)',
      ],
    },
  ),
  ruledItems(
    'Terminator Armour’s T 7, Sv 2+, W 5 and 4+ invulnerable save go to the one Tri-lobe Vector that takes it, which VS Data types in the armour’s rule for its bearer, so the builder shows them in that rule, where BSData prints that model a line of its own (U3 on richardsolomou-hedge#186)',
    {
      'death-guard.tri-lobe-vectors': ['no VS build reaches Tri-lobe Vector:5"/7/2+/5/6+/1/4+/40mm (VS builds show 5"/6/3+/4/6+/1/40mm)'],
    },
  ),
  {
    check: 'datasheet',
    units: new Set(['space-wolves.wulfen-with-storm-shields']),
    detail: /^characteristics or abilities differ/,
    delta: /^(only BSData has ability Storm Shield|no VS build reaches stormshield)$/,
    why: 'the card gives these Wulfen no shield wargear and prints no Storm Shield ability: their 4+ invulnerable save is on the datasheet, as VS Data reads it',
  },
  {
    check: 'datasheet',
    units: new Set([
      'chaos-space-marines.huron-blackheart',
      'necrons.catacomb-command-barge',
      'death-guard.great-unclean-one',
      'chaos-space-marines.noctilith-crown',
      'necrons.the-silent-king',
    ]),
    detail: /^characteristics or abilities differ/,
    delta:
      /^(Huron Blackheart OC: BSData 1, VS Data 2|Catacomb Command Barge OC: BSData 3, VS Data 4|Great Unclean One T: BSData 12, VS Data 13|(Noctilith Crown|Szarekh|Triarchal Menhir) LD: BSData 6\+, VS Data 5\+)$/,
    why: 'a standing aura reaches the unit that has it, which VS Data shows on its sheet (Lord of Badab’s and Carrier Wave’s OC, Daemon Lord of Nurgle’s Toughness on the Death Guard copy, Malevolent Locus’s Leadership, and the Silent King’s aura on Szarekh’s and the Menhirs’ Leadership) where BSData prints the base characteristic',
  },
  ruledItems(
    'the rulings on richardsolomou-hedge#155: VS Data’s sheet stands where the printed datasheet agrees with it, prints neither side’s item, prints it only inside another ability or as an option’s wargear, or is not on hand',
    VS_DATA_STANDS,
  ),
  // ---- VS Data gaps (richardsolomou-hedge#160) ----
  // VS Data's sheet lacks or misreads an item the printed datasheet decides. v0.1.14 fixed the god-legion daemons';
  // these wait on a later release (vs-data#374 among them). Remove this ruling with the pin that fixes the last: the
  // unused-ruling guard reports each item a pin settles.
  ruledItems('richardsolomou-hedge#160: a VS Data gap, where the printed datasheet decides the item against VS Data’s sheet', VS_DATA_GAPS),
  // ---- end of the VS Data gaps ----
]
/**
 * Datasheets whose VS Data first fielding is another build than the catalogue's default, by VS Data unit ID, with the VS
 * build that matches it: the simulator fields both sides on that one build, so its damage compares their profiles, not
 * where each starts. A Death Korps Grenadier Squad starts on nine with a Heavy Weapons Team where BSData fields ten
 * bodies, and a Techmarine on Bike's required wargear choice prints no default, so VS Data starts it on one servo arm.
 */
const SIMULATED_AS = new Map<string, (first: VsRosterUnit) => VsRosterUnit>([
  // A Grenadier Sergeant and nine Grenadiers.
  ['astra-militarum.death-korps-grenadier-squad', (first) => vsResized(definitions, first, 10)],
  [
    'space-marines.techmarine-on-bike',
    (first) =>
      vsWithChoice(definitions, first, 'space-marines.techmarine-on-bike.techmarine-on-bike-wargear', {
        'space-marines.techmarine-on-bike.flamer-and-plasma-cutter-and-2-servo-arm': 1,
      }),
  ],
])
/**
 * Datasheets every check passes that a VS Data release still over-admits in a way the parity can't see, by VS Data unit
 * ID, so the builder keeps adding them as the catalogue builds them until a release with the fix is pinned.
 */
const HELD_BACK = new Map<string, string>()
const RULED_SUFFIX = ' (ruled for VS Data)'

const differences = new Map<string, Map<string, string[]>>()
/** Each unit's sheet deltas behind its `datasheet` difference, which `--list` prints under it. */
const deltasOf = new Map<string, readonly string[]>()
/** Each difference a ruling settled, with every ruling it matched, for `deadRulings`. */
const settled: SettledDifference[] = []
/** What kept each simulator override (`SIMULATED_AS`) the comparison reached from fielding its VS build, by VS Data unit ID. */
const overrideFaults = new Map<string, string[]>()
/** Each check's differences, by VS Data unit ID; one a ruling settles is filed apart. */
/** The datasheets each ruled class of sheet difference settled (`classDelta`), by VS Data unit ID. */
const classed = new Map<SheetClass, Set<string>>()
const differ = (check: string, unit: string, detail: string, delta?: readonly string[]) => {
  const name = definitions.get('unit', unit)?.name ?? unit
  const applies = (row: (typeof RULED)[number]) =>
    row.check === check &&
    (row.units === 'any' || row.units.has(unit) || row.units.has(name)) &&
    (row.detail instanceof RegExp ? row.detail.test(detail) : row.detail(detail, unit))
  const takes = (row: (typeof RULED)[number], item: string) => (row.delta instanceof RegExp ? row.delta.test(item) : row.delta!(item, unit))
  const whole = RULED.flatMap((row, at) => (applies(row) && !row.delta ? [at] : []))
  // Each item of the difference by the rulings that settle it, which settle the whole only where every item has one.
  const byItem = (delta ?? []).map((item) => RULED.flatMap((row, at) => (applies(row) && row.delta && takes(row, item) ? [at] : [])))
  const itemized = !whole.length && byItem.length > 0 && byItem.every((rows) => rows.length)
  const ruled = whole.length > 0 || itemized
  if (whole.length) settled.push({ unit, rulings: whole })
  else if (itemized) for (const rows of byItem) settled.push({ unit, rulings: rows })
  // A unit can differ in more than one comparison, as each book's copy; --list shows every item of each.
  if (delta?.length) deltasOf.set(unit, [...new Set([...(deltasOf.get(unit) ?? []), ...delta])])
  const filed = ruled ? `${check}${RULED_SUFFIX}` : check
  const byUnit = differences.get(filed) ?? new Map<string, string[]>()
  differences.set(filed, byUnit)
  byUnit.set(unit, [...(byUnit.get(unit) ?? []), detail])
}
const checked = new Map<string, number>()
const count = (check: string) => checked.set(check, (checked.get(check) ?? 0) + 1)
/** Whether a rule is a weapon keyword, as Blast, Anti-fly 2+ or Devastating Wounds, rather than an ability of the unit's. */
const weaponRule = (name: string) => {
  const written = normalizeCombatKeyword(name)
  return combatKeyword(name) !== null || WEAPON_ABILITY_KINDS.some((kind) => written === kind || written.startsWith(`${kind}-`))
}
/** An Enhancement's name, without the "(Upgrade)" or "(Aura)", in either brackets, one source prints and the other leaves out. */
const enhancementName = (name: string) => same(name.replace(/[([](upgrade|aura)[)\]]/gi, ''))
const special = (choice: Priced['choices'][number]) => 'kind' in choice && Boolean(choice.kind)

/**
 * What a unit can reach: every wargear it carries or can take, and for each it can only take, the most one choice gives
 * it, which is what the player meets on one stepper. Sums across choices would count a room several share more than once.
 */
type Reach = { names: Set<string>; most: Map<string, number> }
const reached = (): Reach => ({ names: new Set(), most: new Map() })
const offer = (reach: Reach, key: string, n: number) => {
  reach.names.add(key)
  reach.most.set(key, Math.max(reach.most.get(key) ?? 0, n))
}

/** The BSData unit's reach, by VS Data's spelling where it has one. Allegiances are not wargear. */
function bsdataReach(unit: Priced, vsKeys: ReadonlySet<string>, allegiances: ReadonlySet<string>, vsUnit: string) {
  const reach = reached()
  // BSData holds a required allegiance, as a Daemon Prince's Khorne, as the wargear its tree starts with.
  const held = new Set(unit.wargear.flatMap((piece) => (allegiances.has(same(piece.name)) ? [] : [vsSpelling(piece.name, vsKeys, vsUnit)])))
  for (const key of held) reach.names.add(key)
  for (const choice of unit.choices.filter((candidate) => !special(candidate))) {
    const total = new Map<string, number>()
    for (const option of choice.options) {
      // An option the catalogue allows none of offers nothing, though its choice lists it.
      if (option.max <= 0 || allegiances.has(same(option.name))) continue
      const pieces = (option as { pieceCounts?: { name: string; count: number }[] }).pieceCounts
      const counts = pieces?.length
        ? pieces.map((piece) => ({ ...piece, count: piece.count / Math.max(1, option.count) }))
        : [{ name: option.name, count: 1 }]
      for (const piece of counts) {
        const key = vsSpelling(piece.name, vsKeys, vsUnit)
        total.set(key, Math.max(total.get(key) ?? 0, piece.count * option.max))
      }
    }
    for (const [key, n] of total)
      if (held.has(key)) reach.names.add(key)
      else offer(reach, key, Math.min(n, choice.room))
  }
  return reach
}

/** A VS Data wargear ID's pieces by `wargearKey`, a bundle's contents in its place. */
const keysOf = (id: string) => {
  const found = new Map<string, number>()
  leaves(definitions, id, 1, found)
  return found
}

/** How many of each piece every build of the BSData unit holds: what a wargear choice's options must take at least. */
function bsdataLeast(unit: Priced, vsKeys: ReadonlySet<string>, allegiances: ReadonlySet<string>, vsUnit: string) {
  const least = new Map<string, number>()
  for (const choice of unit.choices.filter((candidate) => !special(candidate) && !isUnitCompositionChoice(candidate)))
    for (const option of choice.options) {
      if (option.min <= 0 || allegiances.has(same(option.name))) continue
      const pieces = (option as { pieceCounts?: { name: string; count: number }[] }).pieceCounts
      const counts = pieces?.length
        ? pieces.map((piece) => ({ ...piece, count: piece.count / Math.max(1, option.count) }))
        : [{ name: option.name, count: 1 }]
      for (const piece of counts) {
        const key = vsSpelling(piece.name, vsKeys, vsUnit)
        least.set(key, Math.max(least.get(key) ?? 0, piece.count * option.min))
      }
    }
  return least
}

/**
 * How many of each piece every build of the VS Data unit holds: wargear no option takes away, all but as many as capped
 * options can take of it, and an option's one required choice; an option the army closes takes and requires nothing.
 */
function vsLeast(picked: VsRosterUnit, army: string) {
  const least = new Map<string, number>()
  const add = (id: string, n: number) => {
    for (const [key, k] of keysOf(id)) least.set(key, (least.get(key) ?? 0) + n * k)
  }
  const options = definitions.optionsOf(picked.unit).filter((option) => armyOpens(option.data, army) !== false)
  const unit = definitions.get('unit', picked.unit)!
  const counts = modelCounts(definitions, picked)
  const models = [...counts.values()].reduce((total, n) => total + n, 0)
  const bounded = (bound: { max: number; per?: Per; bySize?: { size: number; max: number }[] }, carriers: number) => {
    const max = bound.bySize?.find((entry) => entry.size === models)?.max ?? bound.max
    if (bound.per === 'carrier') return max * carriers
    return max * (bound.per ? Math.floor(models / bound.per.models) : 1)
  }
  // How many carriers an option can take its choices on: no more than caps bounding every one of its choices allow, nor
  // than a unit's option group holding them all, as the Black Knights' one grenade launcher in three across both swaps.
  const reach = (option: (typeof options)[number], carriers: number) => {
    const caps = option.data.caps ?? []
    const capped = option.data.choices.every((choice) => caps.some((cap) => cap.choices.includes(choice)))
      ? caps.reduce((total, cap) => total + bounded(cap, carriers), 0)
      : carriers
    const grouped = (unit.data.optionGroups ?? []).flatMap((group) =>
      group.options.some(
        (member) =>
          member.option === option.id && option.data.choices.every((choice) => !member.choices || member.choices.includes(choice)),
      )
        ? [bounded(group, carriers)]
        : [],
    )
    return Math.min(carriers, capped, ...grouped)
  }
  for (const model of definitions.modelsOf(picked.unit)) {
    const n = counts.get(model.id) ?? 0
    if (!n) continue
    const own = options.filter((option) => !option.data.carrier || option.data.carrier === model.id)
    for (const [id, k] of Object.entries(model.data.wargear)) {
      // A swap takes away only as many as it replaces, as a Tankbusta Nob trading 1 of its 2 rokkit pistols.
      const swapped = own.reduce((total, option) => total + reach(option, n) * (option.data.replaces?.[id] ?? 0), 0)
      add(id, Math.max(0, n * k - swapped))
    }
  }
  for (const option of options) {
    const required = option.data.choose.min
    if (required <= 0 || option.data.choices.length !== 1) continue
    add(option.data.choices[0]!, required * (option.data.carrier ? (counts.get(option.data.carrier) ?? 0) : 1))
  }
  return least
}

/**
 * The VS Data unit's reach from each of its `fieldings`: its first, with no choice taken, as a choice the first fielding
 * makes, as the two lascannons a Havoc squad starts with, gives its carriers back to the other choices when the player
 * lets it go, and with each model the first leaves out, as a Corsair Voidscarred Soul Weaver's Channeller Stones.
 */
function vsReach(fieldings: readonly VsRosterUnit[], army: string) {
  const reach = reached()
  for (const unit of fieldings) {
    const held = new Set([...carried(definitions, unit)].flatMap(([id, n]) => (n > 0 ? [...keysOf(id).keys()] : [])))
    for (const key of held) reach.names.add(key)
    for (const option of vsUnitOptions(definitions, unit, army))
      // A choice capped at none at this size offers nothing, as bsdataReach skips an option whose max is 0
      for (const choice of option.choices.filter((candidate) => candidate.most > 0))
        for (const [key, k] of keysOf(choice.id))
          if (held.has(key)) reach.names.add(key)
          else offer(reach, key, k * choice.most)
  }
  return reach
}

type Choice = Priced['choices'][number]
type ChoiceOption = Choice['options'][number] & { pieceCounts?: { name: string; count: number }[] }
type CatalogueBuild = { pick: RosterPick; unit: Priced }

/** The pieces a definition's weapon profiles name by `keyOf`, linked ones too, a piece printing two profiles once. */
const weaponKeys = (definition: Definition, keyOf: (name: string) => string) =>
  new Set(weaponProfiles(definition, loaded.index).flatMap((profile) => (profile.name ? [keyOf(profile.name)] : [])))

/** The weapon profiles an entry prints, by `keyOf`, its own and those of the entries under it. */
function profileKeys(id: string, keyOf: (name: string) => string, seen = new Set<string>()): Set<string> {
  const definition = loaded.index.definitions.get(id)
  if (!definition || seen.has(id)) return new Set()
  seen.add(id)
  const keys = weaponKeys(definition, keyOf)
  for (const entry of definitionAndTarget(definition, loaded.index)) {
    const children = [...(entry.selectionEntries ?? []), ...(entry.entryLinks ?? []), ...(entry.selectionEntryGroups ?? [])]
    for (const child of children) for (const key of profileKeys(child.id, keyOf, seen)) keys.add(key)
  }
  return keys
}

/**
 * The weapons a catalogue pick holds as profiles of the wargear it takes, by `keyOf`, each as many times as the unit
 * fields that wargear, as an Inquisitor's Psychic Gifts print Psychic Shock Wave, and one upgrade stored under 3 models
 * counts 3. A piece printing one weapon twice, as a Kroot rifle its ranged and melee profiles, holds it once. Only taken
 * wargear counts: a weapon a model prints as its own profile is no piece the player chooses.
 */
function profileWeapons(catalogueId: string, pick: RosterPick, keyOf: (name: string) => string) {
  const held = new Map<string, number>()
  // As the combat loadout reads a selection: what each stored count fields, scaled by its holders (`fieldedCount`).
  const walk = (node: Selection, fielded: number, perStored: number) => {
    const definition = loaded.index.definitions.get(node.id)
    if (!definition) return
    const target = targetOf(definition, loaded.index.definitions)
    if ('type' in target && target.type === 'upgrade')
      for (const key of weaponKeys(definition, keyOf)) held.set(key, (held.get(key) ?? 0) + fielded)
    const within = fieldedPerStored(definition, loaded.index, node.count ?? 1, fielded, perStored)
    for (const child of node.selections ?? []) {
      const stored = child.count ?? 1
      if (stored > 0)
        walk(child, fieldedCount(loaded.index.definitions.get(child.id), definition, loaded.index, stored, fielded, within), within)
    }
  }
  const built = buildRosterPick(loaded, catalogueId, [], pick)?.selection
  if (built) walk(built, 1, 1)
  return held
}

/**
 * What each side's legal fieldings hold, where reading their choices' rooms (`bsdataReach`, `vsReach`) leaves the two
 * disagreeing: builds each side's own checker accepts, the catalogue's for BSData and `vsUnitProblems` for VS Data, so a
 * cap several choices share holds, every compatible carrier counts, and pieces are counted as each build holds them.
 * BSData's builds start from the largest pick and from each build taking one option first that opens room for the piece,
 * as a Relic Shield opens a Death Company Captain's thunder hammer or Psychic Gifts an Inquisitor's force weapon, then
 * take one option at a time, an option nested under another taking its parent with it. VS Data's start from each of
 * `vsFieldings` the checker accepts, or the nearest it does (`vsLegalFieldings`), and take a closed option with the
 * choice that opens it (`vsLegalSteps`).
 */
function legalReach(unit: {
  catalogueId: string
  entryId: string
  unitId: string
  largest: number
  big: Priced
  bigPricing: ReturnType<typeof pricing>
  vsFieldings: readonly VsRosterUnit[]
  vsKeys: ReadonlySet<string>
  army: string
}) {
  const { catalogueId, entryId, unitId, largest, big, vsKeys, army } = unit
  const allowed = errorsOf(unit.bigPricing)
  // Builds are priced once each, as the searches for each piece meet the same ones.
  const builds = new Map<string, { build: CatalogueBuild; legal: boolean; sound: boolean } | null>()
  const priced = (pick: RosterPick) => {
    const id = canonical(pick)
    if (builds.has(id)) return builds.get(id)
    const read = pricing(catalogueId, pick)
    const built = read?.units[0]
    const legal = [...errorsOf(read)].every((error) => allowed.has(error))
    // Sound: no catalogue constraint on the unit's models or wargear broken at all, the largest pick's own included.
    const sound = legal && !(read?.errors ?? []).some((error) => CONSTRAINT.test(error.message))
    const build = built ? { build: { pick, unit: built }, legal, sound } : null
    builds.set(id, build)
    return build
  }
  const legalBuild = (pick: RosterPick) => {
    const read = priced(pick)
    return read?.legal ? read.build : null
  }
  const soundBuild = (pick: RosterPick) => {
    const read = priced(pick)
    return read?.sound ? read.build : null
  }
  // A build read whether or not the catalogue accepts it, as one halfway to a legal one.
  const anyBuild = (pick: RosterPick) => priced(pick)?.build ?? null
  const keyOf = (name: string) => vsSpelling(name, vsKeys, unitId)
  const carries = (option: ChoiceOption, key: string) =>
    keyOf(option.name) === key || Boolean(option.pieceCounts?.some((piece) => keyOf(piece.name) === key))
  // One more of an option: a count where its choice holds several, else the option chosen. A count is written with the
  // choice's others as the build holds them, as a spread naming only some leaves the rest short, and one fewer of `from`
  // where it takes that one's place.
  const put = (pick: RosterPick, choice: Choice, option: ChoiceOption, from?: ChoiceOption): RosterPick =>
    choice.room > 1
      ? {
          ...pick,
          spreads: {
            ...pick.spreads,
            [choice.key]: {
              ...Object.fromEntries(choice.options.map((held) => [held.id, held.count])),
              [option.id]: option.count + 1,
              ...(from ? { [from.id]: from.count - 1 } : {}),
            },
          },
        }
      : { ...pick, choices: { ...pick.choices, [choice.key]: option.id } }
  const taking = (pick: RosterPick, choice: Choice, option: ChoiceOption) =>
    option.count < option.max && (choice.room > 1 || !option.count) ? put(pick, choice, option) : null
  // One of an option in place of one of another the choice holds, as a Death Company Marine's plasma pistol for the heavy
  // bolt pistol all ten start with, which leave no room to take it beside them.
  const swaps = (pick: RosterPick, choice: Choice, option: ChoiceOption) =>
    choice.room > 1 && option.count < option.max
      ? (choice.options as ChoiceOption[]).flatMap((from) => (from !== option && from.count > 0 ? [put(pick, choice, option, from)] : []))
      : []
  function* steps(build: CatalogueBuild, takes: (option: ChoiceOption) => boolean, read = legalBuild) {
    const choices = build.unit.choices.filter((choice) => !special(choice))
    for (const choice of choices)
      for (const option of choice.options as ChoiceOption[]) {
        if (!takes(option)) continue
        // An option nested under another's selection is also taken with one more of that selection, as one more
        // specialist model taking its own weapon choice.
        const parents = choices.flatMap((parent) =>
          (parent.options as ChoiceOption[]).flatMap((held) => {
            const withParent = choice.key.startsWith(`${parent.key}/${held.id}/`) && taking(build.pick, parent, held)
            return withParent ? [put(withParent, choice, option)] : []
          }),
        )
        for (const pick of [taking(build.pick, choice, option), ...swaps(build.pick, choice, option), ...parents]) {
          const next = pick && read(pick)
          if (next) yield next
        }
      }
  }
  const start: CatalogueBuild = { pick: { entryId, models: largest }, unit: big }
  let opened: CatalogueBuild[] | undefined
  const openedBuilds = () => (opened ??= [...steps(start, () => true)])
  const buildId = (build: CatalogueBuild) => canonical(build.pick)
  // Where a build has room for one more of the piece.
  const roomFor = (build: CatalogueBuild, key: string) =>
    new Set(
      build.unit.choices.flatMap((choice) =>
        (choice.options as ChoiceOption[]).flatMap((option) =>
          !special(choice) && option.count < option.max && carries(option, key) ? [`${choice.key}/${option.id}`] : [],
        ),
      ),
    )
  const roomLeft = (build: CatalogueBuild, key: string) =>
    build.unit.choices.reduce(
      (total, choice) =>
        total +
        (special(choice)
          ? 0
          : Math.min(
              choice.room - choice.options.reduce((taken, option) => taken + option.count, 0),
              (choice.options as ChoiceOption[]).reduce((room, option) => room + (carries(option, key) ? option.max - option.count : 0), 0),
            )),
      0,
    )
  const bsHeld = (key: string) => (build: CatalogueBuild) =>
    build.unit.wargear.reduce((total, piece) => total + (keyOf(piece.name) === key ? piece.count : 0), 0)
  const vsHeld = (key: string) => (picked: VsRosterUnit) => vsWargear(definitions, picked).get(key) ?? 0
  const vsStarts = vsLegalFieldings(definitions, unit.vsFieldings, 3, army)
  const profiles = new Map<string, Map<string, number>>()
  const profileHeld = (key: string) => (build: CatalogueBuild) => {
    const id = buildId(build)
    let held = profiles.get(id)
    if (!held) profiles.set(id, (held = profileWeapons(catalogueId, build.pick, keyOf)))
    return held.get(key) ?? 0
  }
  return {
    vsMost: (key: string) =>
      legalMost(vsStarts, vsHeld(key), (picked) => vsLegalSteps(definitions, picked, (choice) => keysOf(choice).has(key), undefined, army)),
    /**
     * The most of the piece a BSData build holds: as wargear, from the largest pick and from each build that opens room
     * for it the largest pick lacks, or else as a weapon profile of wargear a build takes (`profileWeapons`). `sound`
     * counts only builds that break none of the catalogue's constraints, the largest pick's own included, as a piece
     * only VS Data's rows offer is BSData's only where a build the catalogue fully accepts holds it.
     */
    bsMost: (key: string, sound = false) => {
      const read = sound ? soundBuild : legalBuild
      const admitted = (build: CatalogueBuild) => Boolean(read(build.pick))
      const before = roomFor(start, key)
      const opening = openedBuilds().filter((build) => admitted(build) && [...roomFor(build, key)].some((at) => !before.has(at)))
      const starts = admitted(start) ? [start, ...opening] : opening
      // One more of the piece, or where none adds one, one more of an option that makes room for another with the
      // piece in it, as a Relic Contemptor's second chainfist opens room for a second combi-bolter, a build the
      // catalogue only accepts with both.
      const held = bsHeld(key)
      function* next(build: CatalogueBuild): Generator<CatalogueBuild> {
        const direct = [...steps(build, (option) => carries(option, key), read)]
        yield* direct
        if (direct.some((step) => held(step) > held(build))) return
        const room = roomLeft(build, key)
        for (const opener of steps(build, (option) => !carries(option, key), anyBuild))
          if (roomLeft(opener, key) > room) yield* steps(opener, (option) => carries(option, key), read)
      }
      const most = legalMost(starts, held, next, buildId)
      if (most) return most
      const prints = (option: ChoiceOption) => profileKeys(option.id, keyOf).has(key)
      const profileStarts = [start, ...openedBuilds()].filter(admitted)
      return legalMost(profileStarts, profileHeld(key), (build) => steps(build, prints, read), buildId)
    },
  }
}

const NATIVE_FILE = path.join(import.meta.dirname, '../src/shared/vsNativeUnits.json')
const bookOf = (catalogueId: string) => ids.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
const matchedPlay = new Set(loaded.factions.flatMap((faction) => unitIdsIn(loaded, faction.id).flatMap((id) => mapped.get(id) ?? [])))
// The Legends and Crucible units the picker offers a list by a catalogue datasheet in the current rules version: listed for
// a book and let into its lists (`isOfferedToLists`). An unoffered one, a copy VS Data marks not exact (`isVsUnoffered`), never becomes a
// VS pick; a Legends datasheet the catalogue hides becomes one only for the lists already saved with it (`savedOnly`).
const offeredOutsideMatchedPlay = new Set(
  version.base
    ? loaded.factions.flatMap((faction) =>
        unitIdsIn(loaded, faction.id, { nonMatchedPlay: true }).flatMap((entryId) => {
          const unit = inBook(mapped, faction.id, entryId)
          const data = unit ? definitions.get('unit', unit)?.data : undefined
          return unit && (data?.legends || data?.crucible) && isOfferedToLists(loaded, faction.id, entryId) ? [unit] : []
        }),
      )
    : [],
)
const listing = parityListing(
  loaded.factions.flatMap((faction) => {
    const book = bookOf(faction.id)
    if (!book) return []
    return unitIdsIn(loaded, faction.id, { nonMatchedPlay: true }).flatMap((entryId) => {
      const unitId = inBook(mapped, faction.id, entryId)
      return unitId
        ? [
            {
              catalogueId: faction.id,
              entryId,
              unitId,
              own: definitions.get('unit', unitId)!.data.faction === book,
              direct: mapped.get(entryId) === unitId,
            },
          ]
        : []
    })
  }),
)
// A Legends datasheet the catalogue hides is compared too, in its own faction's book, as VS Data offers it there, or else
// in a chapter's whose parent faction owns it, as an Ultramarines list holds the Space Marines' Chaplain Cassius. The
// picker never offers one (`book-datasheets.json` leaves it out), but a list saved with it still reads it, so one that
// agrees is built as a VS pick there (`savedOnly`), unless VS Data marks its copy not exact (`isVsUnoffered`).
const listedEntries = new Set([...listing.values()].map(({ entryId }) => entryId))
const savedOnly = new Set<string>()
for (const chapter of [false, true])
  for (const faction of loaded.factions) {
    const book = bookOf(faction.id)
    const owner = book && (chapter ? definitions.get('faction', book)?.data.parent : book)
    if (!owner) continue
    for (const entryId of datasheetsOf(loaded.index, faction.id)) {
      const unit = inBook(mapped, faction.id, entryId)
      const data = unit ? definitions.get('unit', unit)!.data : undefined
      if (unit && !listedEntries.has(entryId) && data?.legends && data.faction === owner) {
        listing.set(`${entryId}|${unit}`, { catalogueId: faction.id, entryId, unitId: unit })
        listedEntries.add(entryId)
        if (version.base && isOfferedToLists(loaded, faction.id, entryId)) savedOnly.add(unit)
      }
    }
  }
// An option gated on the army is open in some armies and closed in others, as a Crucible Champion of the Chapter's vows
// only in Black Templars lists, so a unit is compared once more in the first book that offers it and reads its gates
// differently from every book it is compared in already.
const gateReading = (unitId: string, book: string) =>
  definitions
    .optionsOf(unitId)
    .map((option) => armyOpens(option.data, book))
    .join()
const gateReadings = new Map<string, Set<string>>()
for (const { catalogueId, unitId } of listing.values())
  gateReadings.set(unitId, (gateReadings.get(unitId) ?? new Set()).add(gateReading(unitId, bookOf(catalogueId)!)))
for (const faction of loaded.factions) {
  const book = bookOf(faction.id)
  if (!book) continue
  for (const entryId of unitIdsIn(loaded, faction.id, { nonMatchedPlay: true })) {
    const unitId = inBook(mapped, faction.id, entryId)
    const readings = unitId ? gateReadings.get(unitId) : undefined
    if (!unitId || !readings || !isOfferedToLists(loaded, faction.id, entryId)) continue
    const reading = gateReading(unitId, book)
    if (readings.has(reading)) continue
    readings.add(reading)
    listing.set(`${entryId}|${unitId}|${book}`, { catalogueId: faction.id, entryId, unitId })
  }
}

// The defenders every attacker is measured against, as the simulator fields them: big guns saturate against Intercessors,
// so a vehicle tells their loadouts apart.
const marines = loaded.factions.find((faction) => faction.name === 'Imperium - Adeptus Astartes - Space Marines')!.id
// Each keeps its keywords, which an attacker's rule can ask of it, as a Lethal Hits that excludes VEHICLES.
const defenderTarget = (name: string) => {
  const entryId = unitIdsIn(loaded, marines).find((id) => loaded.index.definitions.get(id)?.name === name)!
  const defender = rosterCombatant(loaded, rules, { catalogueId: marines, detachmentIds: [], picks: [{ entryId }], pickIndex: 0 })!
  const fielded = { sheet: defender.selected, carriers: defender.carriers, models: defender.models }
  return {
    target: combatUnitTarget(fielded).target!,
    keywords: defender.selected.keywords,
    defender: { ...fielded, rules: activeCombatRules(defender.rules, {}) },
  }
}
const targets = [
  { name: 'Intercessors', ...defenderTarget('Intercessor Squad') },
  { name: 'a Land Raider', ...defenderTarget('Land Raider') },
]
/** Every choice left open, for the weapon search to settle. */
const searched = { preferences: {}, excluded: noExclusions(), allocation: [] }

let units = 0
/** The name of each datasheet compared, by VS Data unit ID. */
const compared = new Map<string, string>()
for (const { catalogueId, entryId, unitId } of listing.values()) {
  {
    const faction = { id: catalogueId }
    const book = bookOf(catalogueId)!
    if (only && !only.has(unitId)) continue
    // The army the list is built in, which opens or closes an option gated on it.
    const army = book
    const first = vsFirstFielding(definitions, unitId, army)
    const sizes = definitions.get('unit', unitId)!.data.sizes
    const largest = Math.max(...sizes)
    const plain = priceOf(faction.id, { entryId })
    if (!plain) {
      differ('builds', unitId, 'BSData does not price it')
      continue
    }
    units++
    compared.set(unitId, definitions.get('unit', unitId)!.name)

    count('sizes')
    const bsAdmits = plain.size.options ?? Array.from({ length: plain.size.max - plain.size.min + 1 }, (_, at) => plain.size.min + at)
    // Where the sizes differ, BSData's are those it builds (`bsdataSizes`).
    const bsSizes = bsAdmits.join() === sizes.join() ? bsAdmits : bsdataSizes(faction.id, entryId, plain, bsAdmits)
    if (bsSizes.join() !== sizes.join()) {
      // BSData's catalogue admits every size between the smallest and largest; the field manual prices only some of them.
      const listed = sizes.every((size) => bsSizes.includes(size)) && sizes[0] === bsSizes[0] && sizes.at(-1) === bsSizes.at(-1)
      differ(listed ? LISTED_SIZES : 'sizes', unitId, `BSData ${bsSizes.join('/')}, VS Data ${sizes.join('/')}`)
    }

    count('wargear')
    const bigPricing = pricing(faction.id, { entryId, models: largest })
    const big = bigPricing?.units[0] ?? plain
    const vsBig = vsResized(definitions, first, largest, army)
    const vsFieldings = [vsBig, { ...vsBig, options: {} }, ...vsAlternateFieldings(definitions, vsBig, [largest], army)]
    const vs = vsReach(vsFieldings, army)
    const allegianceNames = new Set(
      (definitions.get('unit', unitId)!.data.allegiances ?? []).flatMap((entry) =>
        entry.choices.map((id) => same(definitions.get('allegiance', id)?.name ?? id)),
      ),
    )
    const bs = bsdataReach(big, vs.names, allegianceNames, unitId)
    const legal = legalReach({ catalogueId: faction.id, entryId, unitId, largest, big, bigPricing, vsFieldings, vsKeys: vs.names, army })
    // A piece only VS Data's rows offer is BSData's too where a build the catalogue fully accepts holds it, which its
    // counts then settle.
    const vsOnly: string[] = []
    for (const key of new Set([...bs.names, ...vs.names])) {
      if (!vs.names.has(key)) differ('wargear', unitId, `only BSData offers ${key}`)
      else if (!bs.names.has(key)) vsOnly.push(key)
    }
    const bsHolds = new Map(vsOnly.map((key) => [key, legal.bsMost(key, true)]))
    for (const [key, n] of bsHolds) if (!n) differ('wargear', unitId, `only VS Data offers ${key}`)
    count('wargear counts')
    for (const [key, n] of bs.most) {
      if (!vs.most.has(key) || vs.most.get(key) === n) continue
      // The rows' rooms disagree, so each side's legal fieldings settle how many the player can take.
      const vsMost = legal.vsMost(key)
      const bsMost = legal.bsMost(key)
      if (bsMost !== vsMost) differ('wargear counts', unitId, `${key}: BSData up to ${bsMost}, VS Data up to ${vsMost} at ${largest}`)
    }
    for (const [key, bsMost] of bsHolds) {
      if (!bsMost) continue
      const vsMost = legal.vsMost(key)
      if (bsMost !== vsMost) differ('wargear counts', unitId, `${key}: BSData up to ${bsMost}, VS Data up to ${vsMost} at ${largest}`)
    }
    // A count the card fixes, as one Breacher's las-volley, which a VS Data option chosen freely lets a squad go without.
    count('wargear minimums')
    const vsAtLeast = vsLeast(vsBig, army)
    for (const [key, n] of bsdataLeast(big, vs.names, allegianceNames, unitId))
      if (n > (vsAtLeast.get(key) ?? 0))
        differ('wargear minimums', unitId, `${key}: BSData at least ${n}, VS Data at least ${vsAtLeast.get(key) ?? 0} at ${largest}`)

    count('keywords')
    // A catalogue datasheet that stands for one of a VS Data unit's allegiances, as one Soul Grinder datasheet per god does,
    // is compared with the VS pick taking that allegiance.
    const { unit: _unit, ...firstPick } = vsFirstPick(
      definitions,
      unitId,
      { roster: { faction: book, detachments: [] } },
      allegianceOf[entryId],
    )
    // A unit has all its models' keywords, so one VS Data prints on a fielded model and BSData leaves off the unit agrees.
    const counts = modelCounts(definitions, { unit: unitId, ...firstPick })
    const fromModels = new Set(
      definitions.modelsOf(unitId).flatMap((model) => ((counts.get(model.id) ?? 0) > 0 ? (model.data.keywords ?? []).map(same) : [])),
    )
    const bsKeywords = bsdataKeywordsOf(faction.id, { entryId }, plain)
    const vsKeywordsOf = (pick: RosterPick, bsdata: string) =>
      keywordsOf(priceOf(faction.id, pick)?.keywords)
        .split(',')
        // VS Data prints a datasheet's own name as a keyword, as the app does, where BSData spells it shorter or leaves it off.
        .filter(
          (keyword) =>
            (!fromModels.has(keyword) && keyword !== same(definitions.get('unit', unitId)!.name)) || bsdata.split(',').includes(keyword),
        )
        .join()
    const vsKeywords = vsKeywordsOf({ entryId, vs: { models: {}, options: {}, ...firstPick } }, bsKeywords)
    if (vsKeywords !== bsKeywords) differ('keywords', unitId, `BSData ${bsKeywords}, VS Data ${vsKeywords}`)
    // A VS pick's datasheet (characteristics and abilities) is read from its catalogue tree, which follows the pick's VS
    // Data choices through the options map (`vsShellSpreads`), with the abilities VS Data's links hold for it in place of
    // those the tree shows for them. Each choice's datasheet is compared with the catalogue option the map files it under.
    // A choice the map can't place leaves the tree unarmed, so its datasheet is held to VS Data's links instead, and every
    // ability and characteristic a catalogue build reaches must be reachable by a VS build.
    count('datasheet')
    // The sheet a player reads (`rosterLoadoutDatasheets`), not the simulator's, which leaves a standing ability's own
    // changes, as a Blood Chalice's Toughness or a Shining Aegis's save, to the combat rules that apply them.
    const playerSheet = (pick: RosterPick) =>
      rosterLoadoutDatasheets(loaded, { catalogueId: faction.id, entryId, detachmentIds: [], picks: [pick], pickIndex: 0 }, rules).selected
    type Sheet = NonNullable<ReturnType<typeof playerSheet>>
    type Value = Sheet['profiles'][number]['values'][number]
    // A sheet's characteristic lines, each value as `printed` reads it. With a VS build's `bearing`, each save only its
    // bearers gain (`bearerSaves`) is on its bearer's line, as the catalogue prints it, and one no line takes is `unplaced`
    // (`withBearerSaves`).
    const linesOf = (sheet: Sheet, bearing?: Bearing, printed = (value: Value, _profile: string) => value.value) => {
      const lines = sheet.profiles
        .filter((profile) => profile.type !== 'Ranged Weapons' && profile.type !== 'Melee Weapons')
        .map((profile) => ({
          id: profile.id,
          unit: profile.type === 'Unit',
          name: profile.name,
          values: profile.values.map((value) => ({
            name: value.name,
            value: printed(value, profile.name),
            ...(value.modifiers?.length ? { modifiers: value.modifiers, baseValue: value.baseValue } : {}),
          })),
        }))
      const statLines = lines.filter((line) => line.unit)
      const placed = bearing ? withBearerSaves(statLines, sheet.bearerSaves ?? [], bearing) : { lines: statLines, unplaced: [] }
      return { lines: lines.map((line) => (line.unit ? placed.lines[statLines.indexOf(line)]! : line)), unplaced: placed.unplaced }
    }
    // A save no line takes stays in the sheet's key as a line of its own, so the sheets differ where it goes unshown. One
    // the catalogue sheet states through an ability of its source's name, as BSData or VS Data spells it on the unit,
    // giving that same save (`shown`, by `statedSaves`), as it gives a storm shield's 4+ where no line prints it, is not
    // lost: a Decimus Kill Team's Astartes shield ability gives the save of VS Data's storm shield.
    const characteristicsOf = (
      sheet: Sheet,
      bearing?: Bearing,
      printed?: (value: Value, profile: string) => string,
      shown: readonly string[] = [],
    ) => {
      const { lines, unplaced } = linesOf(sheet, bearing, printed)
      return [
        // A base as BSData prints it, its shape left off (`foldedBase`), as the ruled `base` class reads it.
        ...lines.map(
          (line) =>
            `${line.name}:${line.values.map((value) => (value.name.toUpperCase() === 'BASE' ? foldedBase(value.value) : value.value)).join('/')}`,
        ),
        ...unshown(unplaced, shown).map((save) => `${save.model} (${save.source}, on no line):${save.value}`),
      ]
    }
    const unshown = <Save extends { source: string; value: string }>(unplaced: readonly Save[], shown: readonly string[]) =>
      unplaced.filter((save) => !shown.includes(`${same(save.source)} ${save.value}`))
    // Each invulnerable save a sheet's abilities give by their text, with the ability's name.
    const statedSaves = (sheet: Sheet) =>
      sheet.abilities.flatMap((ability) => {
        const value = ability.description && invulnerableSaveOf(ability.description, loaded.index.textFacts)
        return value ? [...new Set([`${same(ability.name)} ${value}`, `${same(vsSpelling(ability.name, vs.names, unitId))} ${value}`])] : []
      })
    const sheetOf = (pick: RosterPick, bearing?: Bearing, shown?: readonly string[]) => {
      const sheet = playerSheet(pick)
      if (!sheet) return 'none'
      return sheetKey(sheet, characteristicsOf(sheet, bearing, undefined, shown))
    }
    const vsSheetOf = (unit: VsRosterUnit, shown: readonly string[]) => sheetOf(vsPickOf(unit), bearingFor(unit), shown)
    // A weapon keyword BSData links to a weapon's option as an ability is a core rule VS Data keeps on the weapon's profile.
    // A chip held only while one of its rule's options is chosen is no part of the default datasheet either.
    const abilityNames = (sheet: Sheet) =>
      sheet.abilities.flatMap((ability) => (weaponRule(ability.name) || heldOnlyWhileChosen(ability) ? [] : [ability.name]))
    const sheetKey = (sheet: Sheet, lines: readonly string[]) => JSON.stringify([lines.toSorted(), abilityNames(sheet).toSorted()])
    // What a VS build's carried wargear changes, the sheet credits to the ability that brings it, under VS Data's name or
    // that of the catalogue ability standing for it; with those values put back, a line the catalogue prints unchanged
    // agrees, and each change is listed.
    const statChanges: string[] = []
    const putBack = (unit: VsRosterUnit, shown: readonly string[]) => {
      const sheet = playerSheet(vsPickOf(unit))
      if (!sheet) return null
      const abilityLinks = loaded.vsRoster?.abilities
      const credits = new Set(
        [...vsCarriedAbilities(definitions, unit)].flatMap((id) =>
          vsRecordFactsOf(loaded, `ability:${id}`)?.characteristics
            ? [
                ...(abilityLinks?.names[id] ? [abilityLinks.names[id]] : []),
                ...sheet.abilities.flatMap((ability) =>
                  abilityLinks && vsDataRecordOfBsdata(abilityLinks.records, ability.id, entryId) === `ability:${id}` ? [ability.name] : [],
                ),
              ]
            : [],
        ),
      )
      const changes: string[] = []
      const lines = characteristicsOf(
        sheet,
        bearingFor(unit),
        (value, profile) => {
          const credit = value.modifiers?.find((source) => credits.has(source))
          if (!credit || value.baseValue === undefined) return value.value
          changes.push(`${profile} ${value.name} ${value.baseValue} → ${value.value} (${credit})`)
          return value.baseValue
        },
        shown,
      )
      return { key: sheetKey(sheet, lines), lines, changes }
    }
    // The wargear a VS build selects, with what bundles include.
    const selectedPieces = (unit: VsRosterUnit) => {
      const pieces = new Set(
        Object.values(unit.options ?? {}).flatMap((chosen) => Object.entries(chosen).flatMap(([id, n]) => (n > 0 ? [id] : []))),
      )
      for (const id of [...pieces]) for (const piece of Object.keys(definitions.get('wargear', id)?.data.includes ?? {})) pieces.add(piece)
      return pieces
    }
    const pieceNames = (unit: VsRosterUnit) => [...selectedPieces(unit)].flatMap((id) => definitions.get('wargear', id)?.name ?? [])
    // Where a VS build's bearer saves go: the names each selected choice holds (its own, its pieces' and the abilities
    // they bring), so a save lands only on the line of the wargear granting it, and how many of each model it fields.
    const bearingFor = (unit: VsRosterUnit) => {
      const fieldedCounts = modelCounts(definitions, unit)
      const namesIn = (id: string): string[] => {
        const piece = definitions.get('wargear', id)
        return [
          piece?.name ?? id,
          ...(piece?.data.rules ?? []).flatMap((rule) => loaded.vsRoster?.abilities?.names[rule] ?? []),
          ...Object.keys(piece?.data.includes ?? {}).flatMap(namesIn),
        ]
      }
      const chosen = Object.values(unit.options ?? {}).flatMap((picked) => Object.entries(picked).flatMap(([id, n]) => (n > 0 ? [id] : [])))
      return bearingOf(
        chosen.map(namesIn),
        definitions.modelsOf(unit.unit).map((model) => ({ name: model.name, count: fieldedCounts.get(model.id) ?? 0 })),
      )
    }
    // The abilities a VS build's selected wargear brings by its own record (a Gun Drone's), and those that record grants
    // outright (a Crucible Terminator Armour's Deep Strike, `vsWargearGrantsOf`), as its sheet names them.
    const ownAbilities = (unit: VsRosterUnit) => {
      const brought = new Set([...selectedPieces(unit)].flatMap((id) => definitions.get('wargear', id)?.data.rules ?? []))
      const granted = [...brought].map((id) => `granted:${vsAbilityId(id)}:`)
      return new Set(
        playerSheet(vsPickOf(unit))?.abilities.flatMap((ability) =>
          (ability.vsDataId && brought.has(ability.vsDataId)) || granted.some((prefix) => ability.id.startsWith(prefix))
            ? [ability.name]
            : [],
        ) ?? [],
      )
    }
    // A sheet key that agrees with the catalogue's apart from what the VS build's selected wargear brings by its own
    // records: their abilities (`abilitiesAgree`) and a line for the bearer of their save (`bearerSaveLines`).
    const agreesApart = (unit: VsRosterUnit, key: string, catalogue: string, own: ReadonlySet<string>) => {
      if (key === 'none' || catalogue === 'none') return false
      const [lines, abilities] = JSON.parse(key) as [string[], string[]]
      const [catalogueLines, catalogueAbilities] = JSON.parse(catalogue) as [string[], string[]]
      const sheet = playerSheet(vsPickOf(unit))
      const pieces = pieceNames(unit)
      // With each save only its bearers gain on their line, as the key reads them.
      const bearer = sheet
        ? bearerSaveLines(
            withBearerSaves(
              sheet.profiles.filter((profile) => profile.type === 'Unit'),
              sheet.bearerSaves ?? [],
              bearingFor(unit),
            ).lines,
            catalogueLines,
            pieces,
          )
        : new Set<string>()
      if (!own.size && !bearer.size) return false
      const kept = lines.filter((line) => !bearer.has(line))
      return JSON.stringify(kept) === JSON.stringify(catalogueLines) && abilitiesAgree(abilities, catalogueAbilities, own)
    }
    // A sheet as the ruled classes read it (`classDelta`): its non-weapon lines and the abilities `abilityNames` keeps, with
    // their kinds, leaving out those a VS build's selected wargear brings by its own records where the catalogue prints none.
    const classedOf = (sheet: Sheet, own: ReadonlySet<string> = new Set(), bearing?: Bearing, shown: readonly string[] = []) => {
      const built = linesOf(sheet, bearing)
      return {
        lines: built.lines,
        abilities: sheet.abilities.filter(
          (ability) => !weaponRule(ability.name) && !heldOnlyWhileChosen(ability) && !own.has(ability.name),
        ),
        unplaced: unshown(built.unplaced, shown),
      }
    }
    // What differs where a VS build's sheet disagrees with a catalogue pick's, item by item (`sheetDelta`), for a ruling
    // to settle only the difference it names.
    const deltas: string[] = []
    const deltaOf = (unit: VsRosterUnit, catalogue: Sheet | null | undefined) => {
      const vsSheet = playerSheet(vsPickOf(unit))
      if (!vsSheet || !catalogue) return [`only ${vsSheet ? 'VS Data' : 'BSData'} has a sheet`]
      const built = linesOf(vsSheet, bearingFor(unit))
      return sheetDelta(
        { lines: built.lines, abilities: abilityNames(vsSheet), unplaced: unshown(built.unplaced, statedSaves(catalogue)) },
        { lines: linesOf(catalogue).lines, abilities: abilityNames(catalogue) },
      )
    }
    // Where a held bearer effect splits a catalogue line in two (`profileFamiliesAgree`): every other line, every ability,
    // and every save on no line as the catalogue's.
    const familiesAgree = (unit: VsRosterUnit, catalogueSheet: Sheet | null | undefined) => {
      const vsSheet = playerSheet(vsPickOf(unit))
      if (!vsSheet || !catalogueSheet) return false
      const built = linesOf(vsSheet, bearingFor(unit))
      const printed = linesOf(catalogueSheet)
      const others = (lines: typeof built.lines) =>
        JSON.stringify(
          lines.flatMap((line) => (line.unit ? [] : [`${line.name}:${line.values.map((value) => value.value).join('/')}`])).toSorted(),
        )
      if (unshown(built.unplaced, statedSaves(catalogueSheet)).length || others(built.lines) !== others(printed.lines)) return false
      if (JSON.stringify(abilityNames(vsSheet).toSorted()) !== JSON.stringify(abilityNames(catalogueSheet).toSorted())) return false
      // The typed effects on characteristics the build's carried wargear brings its bearers alone, as a Shield Drone's Wounds
      // or Shieldvanes' Move and Save, by the ID a bearer's line adds for each: its carried bearer-only changes, and for any
      // other characteristic, the bearer-only changes its own readings show. A change the whole unit takes is on the
      // original line already, so it is never made again on the bearers'.
      const effects = new Map(
        [...vsCarriedAbilities(definitions, unit)].flatMap((id) => {
          const facts = vsRecordFactsOf(loaded, `ability:${id}`)
          const always = (facts?.characteristics ?? []).filter((change) => change.bearerOnly)
          const shown = (facts?.statChanges ?? []).filter(
            (change) => change.scope === 'own' && change.bearerOnly && !always.some((made) => made.kind === change.kind),
          )
          const changes = [...always, ...shown].map(({ kind, set, add }) => ({ kind, set, add }))
          return changes.length ? [[vsAbilityId(id), { name: loaded.vsRoster?.abilities?.names[id] ?? id, changes }] as const] : []
        }),
      )
      return profileFamiliesAgree(
        built.lines.filter((line) => line.unit),
        printed.lines.filter((line) => line.unit),
        effects,
      )
    }
    /**
     * Whether a VS build's sheet agrees with a catalogue pick's as printed, once its carried wargear's changes are put
     * back, or by profile family (`familiesAgree`), leaving out only the abilities its selected wargear's own records bring.
     */
    const agrees = (unit: VsRosterUnit, pick: RosterPick) => {
      const catalogueSheet = playerSheet(pick)
      const catalogue = catalogueSheet ? sheetKey(catalogueSheet, characteristicsOf(catalogueSheet)) : 'none'
      const shown = catalogueSheet ? statedSaves(catalogueSheet) : []
      const built = vsSheetOf(unit, shown)
      if (built === catalogue) return true
      const own = ownAbilities(unit)
      if (agreesApart(unit, built, catalogue, own)) return true
      const base = putBack(unit, shown)
      if (base?.changes.length && (base.key === catalogue || agreesApart(unit, base.key, catalogue, own))) {
        statChanges.push(...base.changes)
        return true
      }
      if (familiesAgree(unit, catalogueSheet)) return true
      // What still differs once the ruled classes are settled (`classDelta`); a sheet with nothing left agrees.
      const vsSheet = playerSheet(vsPickOf(unit))
      if (!vsSheet || !catalogueSheet) {
        deltas.push(...deltaOf(unit, catalogueSheet))
        return false
      }
      // The saves VS Data types for the unit's lines, which its sheet shows by their scope or condition.
      const typedSaves = (loaded.vsProfiles?.lines[unit.unit]?.unit ?? []).flatMap((line) => line.saves)
      const transportCapacity = vsCapacityOf(unit.unit)
      // The abilities the build's selected wargear brings are left out only where the catalogue prints none of them, as
      // `abilitiesAgree` reads them, so a Medi-pack both sheets print still pairs.
      const printed = new Set(catalogueSheet.abilities.map((ability) => classedAbilityName(ability.name)))
      const unprinted = new Set([...own].filter((name) => !printed.has(classedAbilityName(name))))
      const { left, classes } = classDelta(
        {
          ...classedOf(vsSheet, unprinted, bearingFor(unit), shown),
          typedSaves,
          ...(transportCapacity === undefined ? {} : { transportCapacity }),
          ...vsAbilityForms(unit),
        },
        classedOf(catalogueSheet),
      )
      if (left.length) {
        deltas.push(...left)
        return false
      }
      for (const ruled of classes) classed.set(ruled, (classed.get(ruled) ?? new Set()).add(unitId))
      return true
    }
    const choiceAt = new Map(plain.choices.map((choice) => [choice.key, choice]))
    // As many of the option as a VS build takes, up to the choice's room, as 5 Lychguard's shields taken together.
    const catalogueOption = (key: string, optionId: string, name: string, many = 1) => ({
      key,
      optionId,
      name,
      pick:
        (choiceAt.get(key)?.room ?? 1) > 1
          ? ({ entryId, spreads: { [key]: { [optionId]: Math.min(many, choiceAt.get(key)!.room) } } } satisfies RosterPick)
          : ({ entryId, choices: { [key]: optionId } } satisfies RosterPick),
    })
    const optionPicks = plain.choices
      .filter((choice) => !special(choice))
      .flatMap((choice) =>
        choice.options
          .filter((option) => option.count === 0 && option.max > 0)
          .map((option) => catalogueOption(choice.key, option.id, option.name)),
      )
    const shell = vsShellIn(loaded, catalogueId, entryId)
    const vsPickOf = (unit: VsRosterUnit): RosterPick => ({
      entryId,
      vs: { ...firstPick, models: unit.models ?? {}, options: unit.options ?? {} },
    })
    // A catalogue option that is one of the unit's allegiances, as a Mark of Chaos is, gives its keywords through VS Data's
    // allegiance, not its wargear. One that changes BSData's keywords otherwise agrees where every VS Data choice standing
    // for it (those the options map files it under, else those of its name or holding wargear of its name) changes VS
    // Data's alike, as a Spotter in place of a Flare launcher takes Smoke from both.
    const sworn = (option: string) => [...allegianceNames].some((name) => same(option) === name || same(option).endsWith(name))
    const vsChoices = vsUnitOptions(definitions, first, army).flatMap((option) =>
      option.choices.map((choice) => ({ option: option.id, choice: choice.id })),
    )
    const granting = optionPicks.flatMap(({ key, optionId, name: option, pick }) => {
      const taking = bsdataKeywordsOf(faction.id, pick)
      if (sworn(option) || taking === bsKeywords) return []
      const filed = vsChoices.filter(({ option: vsOption, choice }) =>
        shell?.[vsOption]?.[choice]?.some(([placeKey, placeOption]) => placeKey === key && placeOption === optionId),
      )
      // As an Inquisitor's Psychic gifts and Psychic shock wave holds Psychic gifts.
      const named = vsChoices.filter(({ choice }) =>
        [choice, ...Object.keys(definitions.get('wargear', choice)?.data.includes ?? {})].some(
          (id) => same(definitions.get('wargear', id)?.name ?? '') === same(option),
        ),
      )
      const takes = ({ option: vsOption, choice }: (typeof vsChoices)[number]) =>
        vsKeywordsOf(vsPickOf(vsWithChoice(definitions, first, vsOption, { [choice]: 1 }, army)), taking) === taking
      if (optionGrantsAgree(filed, named, takes)) return []
      // The keywords the option adds (+) and takes away (-), so a ruling settles only the change it reviewed.
      const had = bsKeywords.split(',')
      const has = taking.split(',')
      const change = [
        ...has.filter((keyword) => keyword && !had.includes(keyword)).map((keyword) => `+${keyword}`),
        ...had.filter((keyword) => keyword && !has.includes(keyword)).map((keyword) => `-${keyword}`),
      ]
      return [`${option} (${change.join(' ')})`]
    })
    if (granting.length) differ('keywords', unitId, `BSData keywords change with ${granting.join(', ')}`)
    const changing: string[] = []
    // A reason with no items of its own is one item, so no itemized ruling passes it (`changeAlone`).
    if (!agrees(first, { entryId })) changing.push('the default loadout')
    for (const option of vsUnitOptions(definitions, first, army))
      for (const choice of option.choices) {
        const name = definitions.get('wargear', choice.id)?.name ?? choice.id
        const standsFor = shell?.[option.id]?.[choice.id]?.[0]
        if (!standsFor) continue
        const taken = vsChoiceWitness(definitions, first, option, choice.id, army)
        const many = taken.options?.[option.id]?.[choice.id] ?? 1
        if (!agrees(taken, catalogueOption(...standsFor, name, many).pick)) changing.push(name)
      }
    // Choices taken together, or one at its most, can crowd each other out of the catalogue tree, where a group holds fewer
    // than VS Data allows, so each must keep the abilities it gives alone.
    const abilitiesIn = (unit: VsRosterUnit) => {
      const sheet = sheetOf(vsPickOf(unit))
      return sheet === 'none' ? [] : (JSON.parse(sheet) as [string[], string[]])[1]
    }
    const unarmed = abilitiesIn(first)
    const takes = vsUnitOptions(definitions, first, army).flatMap((option) =>
      option.choices.map((choice) => {
        // Taken once, or on all its carriers where a uniform option refuses one alone (`vsChoiceWitness`).
        const once = vsChoiceWitness(definitions, first, option, choice.id, army)
        return {
          option: option.id,
          choice: choice.id,
          most: choice.most,
          once,
          gives: abilitiesIn(once).filter((ability) => !unarmed.includes(ability)),
        }
      }),
    )
    const lost = (unit: VsRosterUnit, gives: readonly string[]) => {
      const kept = abilitiesIn(unit)
      return gives.filter((ability) => !kept.includes(ability))
    }
    for (const take of takes) {
      const name = definitions.get('wargear', take.choice)?.name ?? take.choice
      const missing =
        take.most > 1 ? lost(vsWithChoice(definitions, first, take.option, { [take.choice]: take.most }, army), take.gives) : []
      if (missing.length) changeAlone(changing, deltas, `${name} at ${take.most}, which loses ${missing.join(', ')}`)
    }
    takes.forEach((one, at) =>
      takes.slice(at + 1).forEach((other) => {
        // A pair VS Data refuses at every size, as a Skitarii squad's one data-tether or omnispex in all, is no pick to compare.
        const both = vsPairFielding(definitions, first, sizes, one, other, army)
        if (!both) return
        const missing = lost(both, [...one.gives, ...other.gives])
        if (missing.length) changeAlone(changing, deltas, `${one.choice} with ${other.choice}, which loses ${missing.join(', ')}`)
      }),
    )
    const unplaced = vsUnitOptions(definitions, first, army).flatMap((option) =>
      option.choices.flatMap((choice) => (shell?.[option.id]?.[choice.id]?.[0] ? [] : [{ option, choice: choice.id }])),
    )
    if (unplaced.length) {
      const linked = vsLinkedAbilities(definitions, unitId)
      const links = loaded.vsRoster?.abilities
      // The VS Data ability a sheet's ability is: its own id, or the record its catalogue profile stands for, as the reader
      // files a core keyword profile under the unit's own record named for it.
      const recordOf = (ability: { id: string; vsDataId?: string }) => {
        if (ability.vsDataId) return ability.vsDataId
        const record = links && vsDataRecordOfBsdata(links.records, ability.id, entryId)
        if (record?.startsWith('ability:')) return record.slice('ability:'.length)
        const core = record?.startsWith('core-ability:') ? record.slice('core-ability:'.length) : undefined
        return core ? [...linked].find((id) => id.slice(id.lastIndexOf('.') + 1) === core) : undefined
      }
      const reachOf = (pick: RosterPick) => {
        const sheet = playerSheet(pick)
        if (!sheet) return []
        const abilities = sheet.abilities.flatMap((ability) => {
          if (weaponRule(ability.name)) return []
          // An ability VS Data adds by its record also answers to its name, which a catalogue ability no record files
          // spells alike, as Vox-caster and voxcaster.
          const record = recordOf(ability)
          return record
            ? [`ability:${record}`, ...(ability.vsDataId ? [`named:${same(ability.name)}`] : [])]
            : [`named:${same(ability.name)}`]
        })
        return [...characteristicsOf(sheet).map((line) => `characteristic:${line}`), ...abilities]
      }
      // Each choice taken once, and each model the first fielding leaves out fielded at the smallest size that holds it.
      const builds = [first, ...takes.map((take) => take.once), ...vsAlternateFieldings(definitions, first, sizes, army)]
      const reachedByVs = new Set(builds.flatMap((unit) => reachOf(vsPickOf(unit))))
      // A catalogue line reached only once a VS build's carried wargear's changes are put back.
      const putBackLines = new Map(
        builds.flatMap((unit) => {
          const base = putBack(unit, [])
          return base?.changes.length ? base.lines.map((line): [string, string[]] => [`characteristic:${line}`, base.changes]) : []
        }),
      )
      // A characteristic line no VS build reaches is shown with the lines VS builds give the same profile.
      const nameOf = (key: string) => {
        if (key.startsWith('ability:')) return links?.names[key.slice('ability:'.length)] ?? key
        const line = key.slice(key.indexOf(':') + 1)
        if (!key.startsWith('characteristic:')) return line
        const profile = line.slice(0, line.indexOf(':') + 1)
        const shown = [...reachedByVs].filter((other) => other.startsWith(`characteristic:${profile}`))
        return shown.length
          ? `${line} (VS builds show ${shown.map((other) => other.slice(other.lastIndexOf(':') + 1)).join(' or ')})`
          : line
      }
      // A save VS Data gives one wargear's bearer, which the catalogue prints as a Unit line of its own with the save
      // added, as a Felarch's Mistshield on "Corsair Voidreaver (Mistshield)", reaches that line: one named for the
      // wargear granting it, equal to the line of the bearer's model apart from that save (`bearerLineReached`).
      const unitLines = (sheet: Sheet) => sheet.profiles.filter((profile) => profile.type === 'Unit')
      const borne = builds.flatMap((unit) => {
        const sheet = playerSheet(vsPickOf(unit))
        return sheet?.bearerSaves?.length ? [{ lines: unitLines(sheet), saves: sheet.bearerSaves, bearing: bearingFor(unit) }] : []
      })
      const catalogueBuilds = [{ entryId }, ...optionPicks.map(({ pick }) => pick)]
      const bearerLines = new Set(
        catalogueBuilds.flatMap((pick) => {
          const sheet = playerSheet(pick)
          return (sheet ? unitLines(sheet) : []).flatMap((line) =>
            borne.some(({ lines, saves, bearing }) => bearerLineReached(line, lines, saves, bearing))
              ? [`characteristic:${line.name}:${line.values.map((value) => value.value).join('/')}`]
              : [],
          )
        }),
      )
      const catalogueLines = catalogueBuilds.flatMap((pick) => {
        const sheet = playerSheet(pick)
        return sheet ? unitLines(sheet) : []
      })
      const vsBuilds = builds.map((unit) => {
        const sheet = playerSheet(vsPickOf(unit))
        return { unit, lines: sheet ? unitLines(sheet) : [] }
      })
      const wargearLines = wargearNamedLines(
        catalogueLines,
        vsBuilds.map(({ unit, lines }) => ({
          pieces: [...carried(definitions, unit)].flatMap(([id, n]) => (n > 0 ? [id.slice(id.lastIndexOf('.') + 1)] : [])),
          lines,
        })),
      )
      const modelLines = modelNamedLines(
        catalogueLines,
        vsBuilds.map(({ lines }) => lines),
        definitions.modelsOf(unitId).map((model) => model.name),
      )
      // A line or ability the ruled classes settle (a Transport profile by its whole key, as its capacity text holds colons) (`classDelta`): a line whose characteristics a VS build's line has
      // under another name, a Transport profile where a VS build has the Transport ability, an army rule, and an ability a
      // VS build names in another spelling or Damaged form.
      const catalogueSheets = catalogueBuilds.flatMap((pick) => playerSheet(pick) ?? [])
      const vsSheets = builds.flatMap((unit) => playerSheet(vsPickOf(unit)) ?? [])
      const valuesPart = (key: string) => key.slice(key.lastIndexOf(':') + 1)
      const vsValues = new Set([...reachedByVs].flatMap((key) => (key.startsWith('characteristic:') ? [valuesPart(key)] : [])))
      const vsNames = new Set(vsSheets.flatMap((sheet) => sheet.abilities.map((ability) => classedAbilityName(ability.name))))
      const transportLines = new Set(
        catalogueSheets.flatMap((sheet) =>
          linesOf(sheet).lines.flatMap((line) =>
            line.unit || !line.values.some((value) => TRANSPORT.test(value.name))
              ? []
              : [`characteristic:${line.name}:${line.values.map((value) => value.value).join('/')}`],
          ),
        ),
      )
      // Whether any build types its role as Support.
      const supports = vsNames.has('support')
      const settledAbility = new Map(
        catalogueSheets.flatMap((sheet) =>
          sheet.abilities.flatMap((ability): [string, SheetClass | null][] => {
            const record = recordOf(ability)
            const key = record ? `ability:${record}` : `named:${same(ability.name)}`
            const base = abilityBase(ability.name)
            if (ability.kind === 'faction') return [[key, 'army rule']]
            if (supports && base === 'leader') return [[key, 'support']]
            const name = classedAbilityName(ability.name)
            return [[key, vsNames.has(name) ? (name.startsWith('damaged ') ? 'damaged' : 'spelling') : null]]
          }),
        ),
      )
      // The Unit lines the catalogue builds print, by name, of which one no VS build prints under its name stands as the
      // catalogue's form of the unit's models (ruling 1), as a model line only one sheet prints does in `classDelta`.
      const catalogueUnitLines = new Set(
        catalogueSheets.flatMap((sheet) => linesOf(sheet).lines.flatMap((line) => (line.unit ? [line.name] : []))),
      )
      const settledByClass = (key: string): SheetClass | null => {
        if (key.startsWith('characteristic:')) {
          const line = key.slice('characteristic:'.length)
          const name = line.slice(0, line.indexOf(':'))
          if (catalogueUnitLines.has(name) && ![...reachedByVs].some((other) => other.startsWith(`characteristic:${name}:`)))
            return 'model line'
          if (transportLines.has(key)) {
            // A Transport profile settles only where no VS build states another main capacity.
            const capacity = capacityIn(valuesPart(key))
            const differs = capacity !== undefined && builds.some((build) => ![undefined, capacity].includes(vsCapacityOf(build.unit)))
            return vsNames.has('transport') && !differs ? 'transport' : null
          }
          return vsValues.has(valuesPart(key)) ? 'model line' : null
        }
        return settledAbility.get(key) ?? null
      }
      const unreached = [...new Set(catalogueBuilds.flatMap(reachOf))].filter((key) => {
        if (reachedByVs.has(key) || bearerLines.has(key) || wargearLines.has(key) || modelLines.has(key)) return false
        const byClass = settledByClass(key)
        if (byClass) {
          classed.set(byClass, (classed.get(byClass) ?? new Set()).add(unitId))
          return false
        }
        const changes = putBackLines.get(key)
        if (changes) statChanges.push(...changes)
        return !changes
      })
      if (unreached.length) {
        changing.push(`${unreached.map(nameOf).join(' and ')}, which no VS build reaches`)
        // Each as an item of the difference, for a ruling to settle only what it names.
        deltas.push(...unreached.map((key) => `no VS build reaches ${nameOf(key)}`))
      }
      for (const { option, choice } of unplaced) {
        const taken = vsChoiceWitness(definitions, first, option, choice, army)
        const sheet = playerSheet(vsPickOf(taken))
        if (!sheet) continue
        const held = vsHeldAbilities(definitions, taken)
        if (taken.enhancement) held.delete(taken.enhancement)
        const shown = new Set(sheet.abilities.flatMap((ability) => [recordOf(ability) ?? []].flat().filter((id) => linked.has(id))))
        // A VS pick adds only the abilities its wargear brings; a unit's own the catalogue prints no text for stays out.
        const brought = vsCarriedAbilities(definitions, taken)
        const extra = [...shown].filter((id) => !held.has(id))
        const missing = [...held].filter((id) => brought.has(id) && !shown.has(id))
        if (extra.length || missing.length)
          changeAlone(
            changing,
            deltas,
            `${definitions.get('wargear', choice)?.name ?? choice}, whose datasheet ${[
              ...(missing.length ? [`lacks ${missing.map((id) => links?.names[id] ?? id).join(' and ')}`] : []),
              ...(extra.length ? [`also shows ${extra.map((id) => links?.names[id] ?? id).join(' and ')}`] : []),
            ].join(' and ')} against VS Data's links`,
          )
      }
    }
    if (changing.length)
      differ('datasheet', unitId, `characteristics or abilities differ with ${changing.join(', ')}`, [...new Set(deltas)])
    if (statChanges.length) differ(CARRIED_STATS, unitId, [...new Set(statChanges)].join('; '))

    // The simulator fields a VS pick by VS Data's carriers, so each weapon has to find its profile as the catalogue's does.
    // Each fights with its rules as they start active, as the simulator fields it: a VS pick's sheet leaves a leader's
    // buffs to its rules, which a BSData pick's profiles already count. Each attacks with the choices and in the order the
    // weapon search settles, as every screen reads it: unsearched, a VS pick attacks in printed order and a BSData pick in
    // the catalogue's, which allocate wounds apart.
    count('simulator')
    const attacksOf = (pick: RosterPick) => {
      const unit = rosterCombatant(loaded, rules, { catalogueId: faction.id, detachmentIds: [], picks: [pick], pickIndex: 0 })
      const attacker = unit && {
        sheet: unit.selected,
        carriers: unit.carriers,
        models: unit.models,
        rules: activeCombatRules(unit.rules, {}),
      }
      return async ({ keywords, defender }: (typeof targets)[number]) => {
        if (!attacker) return attacker
        const preferences = await strongestWeaponPreferences(attacker, defender, searched, {}, async (requests) =>
          requests.map((request) => resolveCombatRequest(request)),
        )
        return combatAttacks(attacker, { keywords, rules: [] }, preferences, noExclusions())
      }
    }
    const damage = (attacks: Awaited<ReturnType<ReturnType<typeof attacksOf>>>, target: (typeof targets)[number]['target']) =>
      attacks
        ? (['ranged', 'melee'] as const)
            .map((phase) => {
              const attack = attacks[phase].base
              if (!attack) return `${phase} none`
              // Weapon profiles alone, without the unit's re-rolls (`combatRuleOptions`): those come from what each build
              // carries, as the catalogue's default Wulfen take a Death Totem a VS pick starts without, which no profile shows.
              const mean = calculateCombat({ ...attack, target, options: { ...DEFAULT_COMBAT_OPTIONS, phase } }).meanDamage
              return `${phase} ${mean.toFixed(2)}`
            })
            .join(', ')
        : 'none'
    const bsAttacks = attacksOf({ entryId })
    const override = SIMULATED_AS.get(unitId)
    const { unit: _simulated, ...simulated } = override?.({ unit: unitId, ...firstPick }) ?? { unit: unitId, ...firstPick }
    const vsPick = { entryId, vs: { models: {}, options: {}, ...simulated } }
    // An override naming an option VS Data no longer holds falls back to the catalogue's build, which agrees with itself,
    // so it counts as used only where the roster fields it by VS Data and VS Data's checker accepts it. A faulted one
    // fails the simulator check outright: comparing damage would match BSData against itself and pass it.
    const faults = override
      ? [
          ...(buildRosterPick(loaded, faction.id, [], vsPick)?.vs ? [] : ['the roster builds it from BSData']),
          ...vsUnitProblems(definitions, { unit: unitId, ...simulated }, army).map((problem) => problem.message),
        ]
      : []
    if (override) overrideFaults.set(unitId, [...(overrideFaults.get(unitId) ?? []), ...faults])
    if (faults.length) differ('simulator', unitId, `VS Data can't field the build it is simulated as: ${[...new Set(faults)].join('; ')}`)
    const vsAttacks = faults.length ? undefined : attacksOf(vsPick)
    if (vsAttacks)
      for (const measured of targets) {
        const { name, target } = measured
        const bsDamage = damage(await bsAttacks(measured), target)
        const vsDamage = damage(await vsAttacks(measured), target)
        if (bsDamage !== vsDamage) differ('simulator', unitId, `BSData ${bsDamage}, VS Data ${vsDamage} against ${name}`)
      }

    count('warlord')
    const roster = { faction: book, detachments: [] as string[] }
    const vsWarlord = vsUnitToggles(definitions, first, { roster }).length > 0
    const bsWarlord = plain.toggles.some((toggle) => toggle.name === 'Warlord')
    if (vsWarlord !== bsWarlord)
      differ('warlord', unitId, `BSData ${bsWarlord ? 'offers' : 'withholds'} it, VS Data ${vsWarlord ? 'offers' : 'withholds'} it`)

    if (vsUnitChoices(definitions, first, { roster }).some((choice) => choice.key === VS_MODELS))
      checked.set('models', (checked.get('models') ?? 0) + 1)

    const own = new Set([book, definitions.get('faction', book)?.data.parent])
    const detachments = definitions.all('detachment').filter((detachment) => own.has(detachment.data.faction))
    const offersAllegiance = Boolean(definitions.get('unit', unitId)!.data.allegiances?.length)
    for (const detachment of detachments) {
      const bsdataId = detachmentOf(faction.id, detachment.id)
      const context = { roster: { faction: book, detachments: [detachment.id] } }
      const picked = vsFirstPick(definitions, unitId, context)
      const choices = vsUnitChoices(definitions, picked, context)
      // A unit that must take an allegiance starts unsworn, so its Enhancements are measured as it holds the first one, as
      // BSData's default offers them.
      const required = choices.find((choice) => choice.key === VS_ALLEGIANCE && !choice.optional)?.options[0]?.id
      const measured = required ? vsUnitChoices(definitions, { ...picked, allegiance: required }, context) : choices
      const vsEnhancements = measured
        .filter((choice) => choice.key === VS_ENHANCEMENT || choice.key === VS_UPGRADE)
        .flatMap((choice) => choice.options.map((option) => enhancementName(option.name)))
      const allegiances = choices.find((choice) => choice.key === VS_ALLEGIANCE)?.options.map((option) => same(option.name)) ?? []
      if (!vsEnhancements.length && !allegiances.length && !(offersAllegiance && bsdataId)) continue
      if (!bsdataId) {
        differ('enhancements', unitId, `${detachment.name} has no BSData Detachment`)
        continue
      }
      const priced = price(faction.id, entryId, [bsdataId])
      if (!priced) continue
      count('enhancements')
      const bsEnhancements = priced.choices
        .filter(special)
        .flatMap((choice) => choice.options.map((option) => enhancementName(option.name)))
        .filter((option) => !allegiances.includes(option))
      const onlyBs = bsEnhancements.filter((option) => !vsEnhancements.includes(option))
      const onlyVs = vsEnhancements.filter((option) => !bsEnhancements.includes(option))
      const spelled = onlyBs.flatMap((printed) => {
        const spelling = onlyVs.find((candidate) => distance(printed, candidate) <= 3)
        return spelling ? [`${printed} / ${spelling}`] : []
      })
      if (spelled.length) differ(SPELLINGS, unitId, `${detachment.name}: ${spelled.join(', ')}`)
      if (onlyBs.length > spelled.length || onlyVs.length > spelled.length)
        differ(
          'enhancements',
          unitId,
          `${detachment.name}:${onlyBs.length ? ` only BSData ${onlyBs.join(', ')}` : ''}${onlyVs.length ? ` only VS Data ${onlyVs.join(', ')}` : ''}`,
        )
      if (!offersAllegiance) continue
      count('allegiance')
      const bsAllegiances = new Set(
        priced.choices.flatMap((choice) =>
          choice.options.flatMap((option) => {
            const named = same(option.name)
            return allegiances.filter((allegiance) => named === allegiance || named.endsWith(allegiance))
          }),
        ),
      )
      if (bsAllegiances.size !== allegiances.length)
        differ('allegiance', unitId, `${detachment.name}: BSData ${bsAllegiances.size}, VS Data ${allegiances.length}`)
    }
  }
}

console.log(`${units} mapped datasheets compared (of ${mapped.size} mapped)`)
for (const [check, total] of [...checked].filter(([name]) => name !== 'models')) {
  const found = differences.get(check)?.size ?? 0
  console.log(`${check}: ${total - found} of ${total} agree`)
}
const differing = new Set([...differences].flatMap(([check, byUnit]) => (accepted(check) ? [] : [...byUnit.keys()])))
console.log(`${units - differing.size} of ${units} agree on every check, or differ only where VS Data follows the app`)
// The datasheets whose sheets agree only once a ruled class of difference is settled (`SheetClass`), by class.
for (const [ruled, datasheets] of [...classed].toSorted(([one], [two]) => one.localeCompare(two)))
  console.log(`datasheet class ${ruled}: ${datasheets.size} datasheets`)
console.log(`${checked.get('models') ?? 0} datasheets divide their size between freely counted models`)
for (const [check, byUnit] of differences) {
  if (!checked.has(check)) console.log(`${check}: ${byUnit.size} datasheets`)
  if (!values.list) continue
  for (const [unit, details] of byUnit) {
    console.log(`  ${check} | ${definitions.get('unit', unit)!.name} (${unit}): ${details.join('; ')}`)
    if (check.startsWith('datasheet')) for (const delta of deltasOf.get(unit) ?? []) console.log(`      delta: ${delta}`)
  }
}

// Each compared datasheet's own verdict, for `scripts/progress.ts`: each check it differs on with why, leaving out the
// differences where VS Data follows the app, which keep it agreeing.
if (values.json) {
  const result: ChoiceParityResult = {
    edition: version.edition.id,
    units: [...compared.keys()].toSorted().map((unit) => ({
      unit,
      // Only the VS Data issue holding it back, as the rest paraphrases the card.
      held: HELD_BACK.get(unit)?.split(':')[0],
      differences: Object.fromEntries(
        [...differences].flatMap(([check, byUnit]) => (!accepted(check) && byUnit.has(unit) ? [[check, byUnit.get(unit)!]] : [])),
      ),
    })),
    // Built as VS picks wherever a list takes them, though no comparison has a verdict on them (`vsOnlyUnitsIn`). Only the
    // ones the picker offers count: listed for the book with every faction refusal applied (`unitIdsIn`), and let into lists.
    vsOnly: [
      ...new Set(
        loaded.factions.flatMap((faction) => {
          const listed = new Set(unitIdsIn(loaded, faction.id, { nonMatchedPlay: true }))
          return vsOnlyUnitsIn(loaded, faction.id).flatMap(({ entryId, unit }) =>
            listed.has(entryId) && isOfferedToLists(loaded, faction.id, entryId) ? [unit.id] : [],
          )
        }),
      ),
    ].toSorted(),
  }
  fs.mkdirSync(path.dirname(values.json), { recursive: true })
  fs.writeFileSync(values.json, `${JSON.stringify(result)}\n`)
}

// A ruling only a full comparison can find unused, apart from an override it reached that fields no VS build; the current
// rules version's are settled against its app build, so writing it refuses to trust one that no longer settles anything.
const dead = only
  ? deadOverrides(overrideFaults.keys(), overrideFaults)
  : [
      ...deadRulings(RULED, settled, compared),
      ...[...namedItems].flatMap(([why, { items, reached: hit }]) =>
        Object.entries(items).flatMap(([unit, named]) =>
          named.flatMap((item) => (hit.has(`${unit}\t${item}`) ? [] : [`${why}: ${unit} ${item}`])),
        ),
      ),
      ...deadOverrides(SIMULATED_AS.keys(), overrideFaults),
    ]
for (const ruling of dead) console.log(`unused ruling: ${ruling}`)
if (enrolling && version.base && dead.length) throw new Error(`${dead.length} rulings settle no difference; remove them first`)

// The datasheets the builder fields by VS Data: every one compared that differs only where VS Data follows the app and is
// either a matched-play one or, in the current rules version, a Legends or Crucible one the picker offers or a hidden
// Legends one a saved list holds. Enrolling a unit only builds it as a VS pick; the picker still offers what it offered.
if (enrolling) {
  const offered = (unit: string) =>
    (matchedPlay.has(unit) && !definitions.get('unit', unit)!.data.legends) || offeredOutsideMatchedPlay.has(unit) || savedOnly.has(unit)
  const native = [...compared.keys()].filter((unit) => !differing.has(unit) && offered(unit) && !HELD_BACK.has(unit)).toSorted()
  for (const [unit, why] of HELD_BACK) console.log(`held back ${unit}: ${why}`)
  const committed = fs.readFileSync(NATIVE_FILE, 'utf8')
  const written = JSON.parse(committed) as Record<string, string[]>
  const before = written[version.edition.id] ?? []
  written[version.edition.id] = native
  const sorted = Object.fromEntries(Object.entries(written).toSorted(([one], [other]) => one.localeCompare(other)))
  const expected = `${JSON.stringify(sorted, null, 2)}\n`
  const file = path.relative(process.cwd(), NATIVE_FILE)
  if (values.write) {
    fs.writeFileSync(NATIVE_FILE, expected)
    console.log(`wrote ${native.length} ${version.edition.id} datasheets to ${file}`)
  } else if (committed === expected) {
    console.log(`${file} matches the ${native.length} ${version.edition.id} datasheets --write would enrol`)
  } else {
    // A hand edit can also reorder or reformat the file, which leaves no datasheet to name.
    for (const unit of native.filter((id) => !before.includes(id))) console.log(`missing ${unit}`)
    for (const unit of before.filter((id) => !native.includes(id))) console.log(`not enrolled ${unit}`)
    console.error(
      `${file} differs from what --write enrols in ${version.edition.id}: run scripts/vsDataChoiceParity.ts --edition ${version.edition.id} --write`,
    )
    process.exitCode = 1
  }
}
