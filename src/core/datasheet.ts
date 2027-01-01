import type { WeaponMechanic } from './vsDataConstruction'
import type { NonMatchedPlayKind } from './name'
import type { PrintedTransport } from './transport'
import type { ReminderSuggestion } from './reminders'
import type { EnemyEffect } from './enemyEffects'
import type { CoreAbility } from './vsDataConstruction'
import type { AbilityGrantAgainst, ConversionFacts } from './textFacts'
import { splitWeaponKeywords } from './ruleReference'
export type AbilityKind = 'core' | 'faction' | 'datasheet' | 'rule' | 'upgrade' | 'wargear'

export type DatasheetRelationship = {
  kind?: 'leader' | 'support'
  /** Set when it differs from what the name's suffix says. */
  nonMatchedPlay?: NonMatchedPlayKind | null
  name: string
  entryId: string | null
  route: { catalogueId: string; slug: string } | null
}

export type Datasheet = {
  id: string
  /** The member's roster pick on a combat projection. */
  combatPickIndex?: number
  /** Optional, so an answer saved before it, as an offline download holds, still reads. */
  vsUnitId?: string
  slug: string
  referenceRoute: { catalogueId: string; slug: string } | null
  name: string
  points: number | null
  keywords: string[]
  /** Such as a command squad's CHARACTER officer; `keywords` also lists them. */
  modelKeywords?: { models: string[]; keywords: string[] }[]
  /** Given by the unit's selections or wargear, as a Marker Drone's MARKERLIGHT; `keywords` also lists them. */
  grantedKeywords?: { keyword: string; sources: string[] }[]
  profiles: {
    id: string
    name: string
    type: string
    count?: number
    equipmentName?: string
    /** The VS Data wargear it is a profile of, only on a builder's loadout. */
    wargear?: string
    values: {
      name: string
      value: string
      baseValue?: string
      modifiers?: string[]
      /** Indexed by the displayed keyword occurrences. Null is a grant supplied only as a label. */
      mechanics?: (WeaponMechanic | null)[]
      /** The VS Data rule keys already counted here. Older sheets have display credits alone. */
      modifierRecords?: string[]
    }[]
    /** The variant record each keyword reads, by the keyword as VS Data prints it. */
    keywordRecords?: Record<string, string>
    /** Typed targets. Older saved sheets can name them instead (`savedHunterTargets`). */
    onlyAgainst?: string[]
    /** VS Data's current profile has no target restriction. */
    unrestrictedTargets?: true
    /** The ordinary profile this line replaces for a fielded unit. */
    baseProfile?: string
    /** The unit abilities already counted in this profile's weapon keywords. */
    withAbilities?: string[]
    /**
     * The distance and roll of the Conversion variant `keywordRecords` names, as VS Data types them; a sheet saved before
     * profiles held them has none (`savedConversion`).
     */
    conversion?: ConversionFacts
  }[]
  abilities: {
    id: string
    name: string
    source?: string
    description: string | null
    kind: AbilityKind
    /**
     * On a VS pick, set for an ability the catalogue prints no text for; on a reference sheet, for every ability VS Data
     * links.
     */
    vsDataId?: string
    /**
     * The abilities the player picks one from, by VS Data id in printed order, as Triarch Abilities offers: the unit has
     * each only while picked, so a sheet lists them apart (`abilityPicks`).
     */
    offers?: string[]
    models?: string
    /**
     * Whether this datasheet holds the keyword its army rule is named for (`withArmyRuleKeywords`), as every datasheet
     * repeats its army rules.
     */
    holdsKeyword?: boolean
    /** When a granted ability holds, as "against Psychic Attacks", which its chip marks with an asterisk. */
    condition?: string
    /**
     * Read by the CP gain (`pickCpGains`) and the chip's own text only: the simulator and summaries read no record for a
     * chip, as its grant can hold for some models or under a condition alone.
     */
    grantRecord?: string
    /**
     * The record whose summary states a chip's ability where it has none of its own, or its own where a unit's or leader's
     * rule grants it; read for text and a suggested alert timing, never a CP gain, as the facts are the granting rule's.
     */
    grantStatedIn?: string
    /** An inline ability identified by the granting rule and a local ID. */
    grantLocalId?: string
    /** The grant's identity for combat. It has no standing roll on the datasheet. */
    conditionalFeelNoPain?: { threshold: number; against?: AbilityGrantAgainst[] }
    /** The granting record and, for a unit ability, the pick holding it. */
    grantSources?: { record: string; pickIndex?: number }[]
    /**
     * A granted chip shown among the faction abilities, as Strategic Commander; its kind stays core, as readers of granted
     * chips expect.
     */
    factionAbility?: true
    /** Recorded where the text is a token, so nothing can be suggested from the words. */
    reminder?: ReminderSuggestion
    enemyEffects?: EnemyEffect[]
    /** Copies a pick's sheet merged into this one, whose saved alert keys stay this chip's. */
    mergedIds?: string[]
    /**
     * Alert keys of chips dropped as repeats of this one and, on a pick's sheet, those the ability had while datasheets
     * came from BSData (`withSavedAlertKeys`).
     */
    mergedKeys?: string[]
    /**
     * VS Data's typed core ability for the whole unit, which every core row of a current VS sheet holds; combat and
     * deployment read the value here, and from the name only on a row without it (an untyped grant, or a sheet saved
     * before its rows held it, as an older battle's freeze).
     */
    core?: CoreAbility
    /** A link that only explains a weapon keyword its rules give, so the sheet shows it but combat reads no rule for it. */
    weaponRule?: true
  }[]
  /** VS Data's stat lines the models defend on in place of the Unit profiles, which the sheet still shows. */
  defence?: Datasheet['profiles']
  /**
   * Lines that already print a piece's change for its bearers, as "w/ storm shield", keyed by `vsAbilityId` on a VS pick
   * and the catalogue ability's ID otherwise; every sheet a battle freezes holds it, if empty.
   */
  bearerLines?: Record<string, string[]>
  /**
   * For a battle frozen before `bearerLines`: the rules whose Wounds change its lines already print for every model
   * (`frozenCombatants`).
   */
  frozenPrintedWounds?: string[]
  /**
   * `'line'` in every current freeze, each bearer reading its own line's credits; a read of an older freeze sets `'unit'`,
   * so any line's credit counts for every bearer, as that battle read it (`frozenCombatants`).
   */
  woundsCredits?: 'line' | 'unit'
  /** Only where no profile is those models' alone. */
  bearerSaves?: { model: string; bearers: number; value: string; source: string }[]
  /**
   * Stat lines whose invulnerable save a custom unit sets or takes away: their profiles' saves stand and VS Data's typed
   * ones don't (`withSaves`, `shownSaves`).
   */
  customSaves?: string[]
  /**
   * Named only so its readers' sheets can show them: nothing they did counts, and `after` is the ability printed before
   * each, none for the first.
   */
  removedAbilities?: { ability: Datasheet['abilities'][number]; after: string | null }[]
  /** Pages print these with the choice instead of as abilities. */
  enhancements?: Datasheet['abilities']
  composition: string[]
  loadout: string | null
  wargearOptions: string[]
  wargearGroups?: { instruction: string; options: string[] }[]
  baseSize: string | null
  /** VS Data's capacity in Praetorium's words; a sheet an older server sent, or a frozen one, holds the printed rule. */
  transport: string | null
  /** Set from the VS Data unit's Transport ability, which `transport` can't say. */
  transportRule?: boolean
  /** The linked capacity card. One that says more than its capacity and a split before the battle also stays on the phase sheet. */
  capacityAbility?: { id: string; only: boolean }
  /** For pages that cannot read `composition`'s lines. */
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
    /** Set where a size costs by its mix of models, as "3 × Wolf Guard Headtaker, 3 × Hunting Wolf". */
    mix?: string
    copies?: string
  }[]
  attachments: DatasheetRelationship[]
  /**
   * Bodyguards it leads even with another Leader attached, by the names `attachments` gives them; `beside` limits what that
   * other Leader must be.
   */
  leadsBeside?: { hosts: string[]; beside?: string[] }[]
  leaders: DatasheetRelationship[]
  supporters: DatasheetRelationship[]
  /**
   * `description` holds words where the catalogue prints them, and `vsDataId` the army or Detachment rule record of that
   * name.
   */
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

export const costConditions = (cost: CostRow) =>
  [cost.keyword, cost.faction, cost.detachment, cost.allied ? `as ${cost.allied}` : null, cost.mix, cost.copies].filter(
    (condition): condition is string => Boolean(condition),
  )

/** A core keyword with no rule of its own, as MOBILE, is the record naming the core rules that read it. */
export const KEYWORD_RECORD_KINDS = ['weapon-ability', 'core-ability', 'core-keyword'] as const

/** `key` is `kind:id`, or null where VS Data has none. */
export type ProfileKeyword = { key: string | null; label: string }

const slugOf = (text: string) => text.replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-|-$/g, '')

/**
 * The one place a printed keyword becomes a record: a value or qualifier reads as the ability itself (`SUSTAINED HITS D3`,
 * `LETHAL HITS: non-VEHICLE`), and an Anti keyword as the one Anti ability where it has no record of its own.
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

export const profileKeywords = (value: string | undefined, has: (key: string) => boolean): ProfileKeyword[] =>
  splitWeaponKeywords(value).map((label) => ({ key: keywordRecordKey(label, has), label }))

/**
 * A VS pick's core ability id is `core-ability:…`, which tooltips read exactly rather than by name; undefined for a
 * catalogue ability.
 */
export const abilityRecordKey = (ability: Pick<Datasheet['abilities'][number], 'id'>) =>
  KEYWORD_RECORD_KINDS.some((kind) => ability.id.startsWith(`${kind}:`)) ? ability.id : undefined
