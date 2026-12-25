import type { NonMatchedPlayKind } from './name'
import type { PrintedTransport } from './transport'
import type { ReminderSuggestion } from './reminders'
import type { EnemyEffect } from './enemyEffects'
import type { CoreAbility } from './vsDataConstruction'
import { splitWeaponKeywords } from './ruleReference'
export type AbilityKind = 'core' | 'faction' | 'datasheet' | 'rule' | 'upgrade' | 'wargear'

export type DatasheetRelationship = {
  kind?: 'leader' | 'support'
  /** The catalogue's classification when it differs from the name's suffix. */
  nonMatchedPlay?: NonMatchedPlayKind | null
  name: string
  entryId: string | null
  route: { catalogueId: string; slug: string } | null
}

export type Datasheet = {
  id: string
  /**
   * The VS Data unit the sheet is, where the server knew it while the book and rules version were at hand. Optional, so an
   * answer saved before it, as an offline download holds, still reads.
   */
  vsUnitId?: string
  slug: string
  referenceRoute: { catalogueId: string; slug: string } | null
  name: string
  points: number | null
  keywords: string[]
  /** Keywords only some models have, such as a command squad's CHARACTER officer; `keywords` also lists them. */
  modelKeywords?: { models: string[]; keywords: string[] }[]
  /** Keywords the unit's selections or wargear give it, with the rules that do, as a Marker Drone's MARKERLIGHT; `keywords` also lists them. */
  grantedKeywords?: { keyword: string; sources: string[] }[]
  profiles: {
    id: string
    name: string
    type: string
    count?: number
    equipmentName?: string
    values: { name: string; value: string; baseValue?: string; modifiers?: string[] }[]
    /** On a VS Data line, the weapon ability record each keyword reads where it is a variant, by the keyword as VS Data prints it. */
    keywordRecords?: Record<string, string>
  }[]
  abilities: {
    id: string
    name: string
    source?: string
    description: string | null
    kind: AbilityKind
    /**
     * The VS Data ability a VS pick holds that the catalogue prints no text for, whose summary and facts it reads; on a
     * reference sheet, every ability VS Data links, whose summary the page and search read by it.
     */
    vsDataId?: string
    /**
     * The abilities of this sheet it has the player pick from, by VS Data id in printed order, as Triarch Abilities offers
     * Phaeron of the Stars: the unit has each only while it is picked, so a sheet lists them apart (`abilityPicks`).
     */
    offers?: string[]
    /** The keyword a granted ability is limited to, when only some models in the unit have it. */
    models?: string
    /**
     * On an army rule named for one of its army's keywords, as Synapse, whether this datasheet holds that keyword
     * (`withArmyRuleKeywords`): every datasheet repeats its army rules, so the rule alone does not say it.
     */
    holdsKeyword?: boolean
    /** When a granted ability holds, as "against Psychic Attacks", which its chip marks with an asterisk. */
    condition?: string
    /**
     * The VS Data ability a Detachment's grant links a granted chip to, which its CP gain (`pickCpGains`) and the chip's
     * own rule text read: the simulator and summaries read no record for a chip, as its grant can hold for some models or
     * under a condition alone.
     */
    grantRecord?: string
    /**
     * The VS Data record whose summary states a granted chip's ability where it has no record of its own, as Master of
     * Wolves states Encircling Jaws: the chip's text alone reads it, never its CP gain, as its facts are the granting rule's.
     * A chip that a unit's or its leader's rule grants holds its ability's own record here too, as Mortal Sorcery (Aura)'s
     * Mortal Sorcery does, for its text alone, and its alert's suggested timing where that record grants nothing.
     */
    grantStatedIn?: string
    /**
     * Set on a granted chip whose record a datasheet holds as a faction ability, as Strategic Commander, so it shows
     * among the faction abilities; its kind stays core, as what reads granted chips reads them by it.
     */
    factionAbility?: true
    /** What its text suggests for a reminder, recorded where the text is a token. */
    reminder?: ReminderSuggestion
    /** What its VS Data record says it does to enemy units outside attacks, which a battle's reminders put into words. */
    enemyEffects?: EnemyEffect[]
    /**
     * The IDs of the other copies a pick's shown sheet merged into this one (`shownPickSheet`), as a Captain's second Relic
     * Shield, under whose keys an alert a player saved before the merge stays this chip's.
     */
    mergedIds?: string[]
    /**
     * The alert keys of the granted chips a pick's shown sheet dropped as repeats of this one (`shownPickSheet`), as the
     * core chip of Condemnatory Psalms beside Seraphim's own copy, whose saved alerts stay this chip's; on a pick's
     * sheet, also the keys the ability had while datasheets came from BSData (`withSavedAlertKeys`).
     */
    mergedKeys?: string[]
    /**
     * VS Data's typed core ability the row stands for, as a Feel No Pain and its roll: one the whole unit holds
     * (`withVsCoreValues`), or one a rule grants it outright, as a leader's Feel No Pain or Deep Strike. Combat and
     * deployment read the value from it, and from the name only on a row without it, as on a sheet VS Data could not read,
     * a grant VS Data leaves untyped, or one a battle froze before rows held it.
     */
    core?: CoreAbility
    /**
     * Set on a link to a weapon ability's definition (a rule carrying the keywords profiles print it as), as The Twin
     * Lance's Sustained Hits and Ignores Cover: the catalogue links them so the sheet explains what its own rules give, as
     * Exemplars of Mont'ka gives both, and the unit has neither itself. The sheet shows it as any other; combat reads no
     * rule for it.
     */
    weaponRule?: true
  }[]
  /** For a VS pick, VS Data's own stat lines its models defend on in place of the Unit profiles, which the sheet still shows. */
  defence?: Datasheet['profiles']
  /**
   * The catalogue's own lines for the bearers of each piece the unit takes, as "Wolf Guard Terminator w/ storm shield" for
   * the storm shield's: each already prints the change. A VS pick keys them by the ability the piece brings
   * (`vsAbilityId`), a catalogue pick by the catalogue ability's ID. Every sheet a battle freezes holds it, if empty.
   */
  bearerLines?: Record<string, string[]>
  /**
   * For a unit read from a battle frozen before its sheets held `bearerLines`, the rules whose Wounds change its lines
   * already print for every model, as that battle read them when it was fielded (`frozenCombatants`).
   */
  frozenPrintedWounds?: string[]
  /**
   * How a Wounds credit a line holds reaches the unit's bearers: every sheet a battle freezes holds `'line'`, each bearer
   * reading the credits of the line it stands on; a read of a freeze made before sets `'unit'`, so a credit any of its lines
   * holds counts for every bearer, as that battle read it (`frozenCombatants`).
   */
  woundsCredits?: 'line' | 'unit'
  /** Invulnerable saves only the models bearing some wargear gain, by model, where no profile is those models' alone. */
  bearerSaves?: { model: string; bearers: number; value: string; source: string }[]
  /**
   * The stat lines, by VS Data ID, whose invulnerable save a custom unit sets or takes away (`withCustomLines`): their
   * profiles' saves stand as printed, and VS Data's typed saves for them don't (`withSaves`, `shownSaves`).
   */
  customSaves?: string[]
  /**
   * The printed abilities the player took away from a custom unit, which only its readers' sheets name: nothing they did
   * counts. `after` is the ID of the ability printed before each, none for the first.
   */
  removedAbilities?: { ability: Datasheet['abilities'][number]; after: string | null }[]
  /** The abilities of the enhancements the unit takes, which pages print with the choice instead of as abilities. */
  enhancements?: Datasheet['abilities']
  composition: string[]
  loadout: string | null
  wargearOptions: string[]
  wargearGroups?: { instruction: string; options: string[] }[]
  baseSize: string | null
  /** VS Data's capacity in Praetorium's words; a sheet an older server sent, or a frozen one, holds the printed rule. */
  transport: string | null
  /** Whether the datasheet prints a Transport rule, as its VS Data unit holds a Transport ability, which `transport` can't say. */
  transportRule?: boolean
  /** How many models `composition` prints, for pages that cannot read its lines. */
  modelCount?: string
  /** What `transport` states, for rules that cannot read its text. */
  transportCapacity?: PrintedTransport
  costs: {
    models: string
    cost: string
    keyword: string | null
    faction: string | null
    detachment: string | null
    /** The army keyword of another army the unit is taken into at this cost, as Imperium is for an Assassin. */
    allied?: string
    /** The models the row prices the unit as, "3 × Wolf Guard Headtaker, 3 × Hunting Wolf", where a size costs by its mix of models. */
    mix?: string
    copies?: string
  }[]
  attachments: DatasheetRelationship[]
  /**
   * Bodyguards it leads even with one other Leader attached, as a Biologus Putrifier joins Plague Marines, by the names
   * `attachments` gives them; `beside` names what that other Leader must be, where the rule limits it.
   */
  leadsBeside?: { hosts: string[]; beside?: string[] }[]
  leaders: DatasheetRelationship[]
  supporters: DatasheetRelationship[]
  /** The rules its keywords and abilities name: words where the catalogue prints them, and the VS Data army or Detachment rule record of that name, whose summary explains it. */
  keywordRules: { name: string; description: string; vsDataId?: string }[]
}

export type DatasheetProfileKind = 'unit' | 'ranged-weapon' | 'melee-weapon' | 'transport' | 'rule' | 'other'

export type DatasheetCharacteristicKind =
  | 'movement'
  | 'toughness'
  | 'save'
  | 'wounds'
  | 'leadership'
  | 'objective-control'
  | 'invulnerable-save'
  | 'base-size'
  | 'range'
  | 'attacks'
  | 'ballistic-skill'
  | 'weapon-skill'
  | 'strength'
  | 'armour-penetration'
  | 'damage'
  | 'keywords'
  | 'other'

type StructuredDatasheetCharacteristic = Datasheet['profiles'][number]['values'][number] & {
  kind: DatasheetCharacteristicKind
}

export type StructuredDatasheetProfile = Omit<Datasheet['profiles'][number], 'values'> & {
  kind: DatasheetProfileKind
  values: StructuredDatasheetCharacteristic[]
}

type CostRow = Datasheet['costs'][number]

/** What a points row applies under, as a page prints it: a keyword, army, Detachment, army it is taken into, mix of models or copies. */
export const costConditions = (cost: CostRow) =>
  [cost.keyword, cost.faction, cost.detachment, cost.allied ? `as ${cost.allied}` : null, cost.mix, cost.copies].filter(
    (condition): condition is string => Boolean(condition),
  )

/**
 * The kinds of VS Data record a weapon keyword or a core ability chip is, whose summary its tooltip shows: a core keyword
 * with no rule of its own, as MOBILE, is the record naming the core rules that read it.
 */
export const KEYWORD_RECORD_KINDS = ['weapon-ability', 'core-ability', 'core-keyword'] as const

/** A weapon keyword as a profile prints it, with the VS Data ability it is by `kind:id`, or null where VS Data has none. */
export type ProfileKeyword = { key: string | null; label: string }

const slugOf = (text: string) => text.replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-|-$/g, '')

/**
 * The VS Data weapon or core ability a printed keyword is, by its `kind:id` among the records `has` holds, or null. A
 * value it takes, as `SUSTAINED HITS D3`, `ANTI-INFANTRY 3+`, `Scouts 6"` or `Deadly Demise D6+2`, and a qualifier, as `LETHAL HITS:
 * non-VEHICLE`, read as the ability itself; an Anti keyword is the one Anti ability where VS Data keeps no record of its
 * own. The one place a printed keyword becomes a record, which tooltips, summaries and bracketed runs all read through.
 */
export function keywordRecordKey(printed: string, has: (key: string) => boolean): string | null {
  const lower = printed
    .replace(/^\[|\]$/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .trim()
  // A value is a roll, a dice expression or a distance in inches, as `Scouts 6"`.
  const plain = (name: string) => name.replace(/(?:\s+(?:\d*d\d+(?:\+\d+)?|\d+(?:\+|["”″])?|x\+?))+$/, '')
  const forms = [lower, lower.split(':')[0]!.trim()].flatMap((name) => [plain(name).replace(/^anti-.*/, 'anti'), plain(name), name])
  const slugs = [...new Set(forms.map(slugOf).filter(Boolean))]
  return slugs.flatMap((slug) => KEYWORD_RECORD_KINDS.map((kind) => `${kind}:${slug}`)).find(has) ?? null
}

/** Each keyword a weapon profile's Keywords characteristic prints, with the VS Data ability it is (`keywordRecordKey`). */
export const profileKeywords = (value: string | undefined, has: (key: string) => boolean): ProfileKeyword[] =>
  splitWeaponKeywords(value).map((label) => ({ key: keywordRecordKey(label, has), label }))

/**
 * The VS Data record an ability chip is by its own id, as a VS pick's core ability is `core-ability:feel-no-pain`, which
 * its tooltip reads exactly rather than by its name; undefined for a catalogue ability.
 */
export const abilityRecordKey = (ability: Pick<Datasheet['abilities'][number], 'id'>) =>
  KEYWORD_RECORD_KINDS.some((kind) => ability.id.startsWith(`${kind}:`)) ? ability.id : undefined
