import { groupBy, RecentlyUsed, remember, uniqueBy } from './collections'
import type { Datasheet, DatasheetCharacteristicKind } from './datasheet'
import { datasheetCharacteristicKind, datasheetProfileKind, datasheetProfilesByKind, defendingSheet } from './datasheetStructure'
import { carrierModelProfiles, combatEquipmentMatches, defendingCarrier, type CombatCarrier } from './combatLoadout'
import { hunterTargets, printedWeaponName, wargearBaseName, wargearKey } from './wargearNames'
import {
  ATTACK_ROLL,
  combatSchema,
  diceExpression,
  printedArmourPenetration,
  type CombatInput,
  type CombatWeapon,
  type CombatPhase,
} from './combat'
import {
  combatKeywordApplies,
  KEYWORD_EFFECTS_NOT_MODELLED,
  normalizeCombatKeyword as normalized,
  weaponKeywordOccurrences,
  withWeaponKeywordOccurrences,
} from './combatKeywords'
import { joinKey } from './text'

type Profile = ReturnType<typeof datasheetProfilesByKind>['profiles'][number]
const characteristic = (profile: Profile, kind: DatasheetCharacteristicKind) => profile.values.find((entry) => entry.kind === kind)
const value = (profile: Profile, kind: DatasheetCharacteristicKind) => characteristic(profile, kind)?.value.trim()
const integer = (text: string | undefined) => (text !== undefined && /^-?\d+\+?$/.test(text) ? Number(text.replace('+', '')) : null)
/** Null when no model prints a number. */
export function highestToughness(sheet: Datasheet) {
  const values = datasheetProfilesByKind(sheet).unit.flatMap((profile) => integer(value(profile, 'toughness')) ?? [])
  return values.length ? Math.max(...values) : null
}

/** VS Data's typed roll (`core`), which a current sheet's core rows and VS Data's Feel No Pain grants hold; null for any other row. */
export function feelNoPainRoll(ability: Pick<Datasheet['abilities'][number], 'kind' | 'name' | 'core' | 'grantLocalId'>): number | null {
  if (ability.kind !== 'core') return null
  if (!ability.core) return ability.grantLocalId ? null : savedFeelNoPainRoll(ability.name)
  return ability.core.ability === 'feel-no-pain' && ability.core.threshold >= 2 && ability.core.threshold <= 6
    ? ability.core.threshold
    : null
}

/** Only a sheet saved before its core rows held VS Data's typed ability, as a battle froze, gives the roll by its name alone. */
function savedFeelNoPainRoll(name: string) {
  const match = /^feel\s+no\s+pain\s+([2-6])\+$/.exec(normalized(name))
  return match ? Number(match[1]) : null
}

/**
 * Allocation groups (05.03) in datasheet order; carriers count each profile's models only when the profiles' defences differ, and models
 * holding different `splitKeywords` are separate groups.
 */
export function combatTarget(
  sheet: Datasheet,
  models: number,
  startingModels = models,
  carriers: readonly CombatCarrier[] = [],
  splitKeywords: readonly string[] = [],
): { target: CombatInput['target'] | null; labels: string[]; keywords: string[][]; error: string | null } {
  const refuse = (error: string) => ({ target: null, labels: [], keywords: [], error })
  const profiles = datasheetProfilesByKind(defendingSheet(sheet)).unit
  const feelNoPain = sheet.abilities.flatMap((ability) =>
    ability.models || (ability.source && startingModels !== 1) ? [] : (feelNoPainRoll(ability) ?? []),
  )
  if (
    profiles.some((profile) => {
      const invulnerable = value(profile, 'invulnerable-save')
      return invulnerable !== undefined && invulnerable !== '-' && integer(invulnerable) === null
    })
  )
    return refuse('This unit has an unsupported invulnerable save.')
  if (!profiles.length) return refuse('This unit has no model profiles.')
  const carried = carriers.map((carrier) => carrierModelProfiles(sheet.defence ? defendingCarrier(carrier) : carrier, profiles))
  // A model whose profile prints no Toughness, Save or Wounds, as a Tidewall's Defence Platform, is no target.
  const defends = (at: number) => (['toughness', 'save', 'wounds'] as const).some((kind) => integer(value(profiles[at]!, kind)) !== null)
  const bystander = carriers.map((carrier, at) => !carrier.unitWide && carried[at]!.length > 0 && !carried[at]!.some(defends))
  const targets = models - carriers.reduce((total, carrier, at) => total + (bystander[at] ? carrier.models : 0), 0)
  // The sheet gives some models keywords of their own, as VS Data's Cadian Commander is its squad's Officer, which a carrier VS Data
  // builds does not hold.
  const ownKeywords = (carrier: CombatCarrier) => [
    ...(carrier.keywords ?? []),
    ...(sheet.modelKeywords ?? []).flatMap((group) =>
      group.models.some((model) => normalized(model) === normalized(carrier.name)) ? group.keywords : [],
    ),
  ]
  const held = (carrier: CombatCarrier) =>
    splitKeywords.filter((keyword) => ownKeywords(carrier).some((own) => normalized(own) === normalized(keyword)))
  // A profile's models holding different split keywords defend apart.
  const defences = profiles.flatMap((profile, index) => {
    if (!defends(index)) return []
    const sets = uniqueBy(
      carriers.flatMap((carrier, at) => (!carrier.unitWide && carried[at]!.includes(index) ? [held(carrier)] : [])),
      (keywords) => keywords.join('\n'),
    )
    return (sets.length ? sets : [[]]).map((keywords) => ({
      index,
      name: profile.name,
      toughness: integer(value(profile, 'toughness')),
      save: integer(value(profile, 'save')),
      wounds: integer(value(profile, 'wounds')),
      invulnerable: integer(value(profile, 'invulnerable-save')),
      keywords,
    }))
  })
  const key = ({ name: _name, index: _index, ...stats }: (typeof defences)[number]) => JSON.stringify(stats)
  let counted: { defence: (typeof defences)[number]; models: number }[]
  if (!defences.length) return refuse('This unit has missing or unsupported defensive characteristics.')
  if (defences.every((defence) => key(defence) === key(defences[0]!))) counted = [{ defence: defences[0]!, models: targets }]
  else {
    const counts = defences.map(() => 0)
    for (const [at, carrier] of carriers.entries()) {
      if (carrier.unitWide || bystander[at]) continue
      const matching = carried[at]!
      if (matching.length !== 1) return refuse(`${carrier.name} could not be matched to a model profile.`)
      const keywords = held(carrier).join('\n')
      counts[defences.findIndex((defence) => defence.index === matching[0] && defence.keywords.join('\n') === keywords)]! += carrier.models
    }
    if (counts.reduce((total, count) => total + count, 0) !== targets) return refuse("Choose the defender's surviving models.")
    counted = defences.map((defence, index) => ({ defence, models: counts[index]! }))
  }
  const groups = new Map<string, { labels: string[]; keywords: string[]; group: Record<string, number | null> }>()
  for (const { defence, models: count } of counted) {
    if (!count) continue
    const existing = groups.get(key(defence))
    if (existing) {
      existing.labels.push(defence.name)
      existing.group.models = (existing.group.models ?? 0) + count
    } else {
      const { name, keywords, index: _index, ...stats } = defence
      groups.set(key(defence), { labels: [name], keywords, group: { ...stats, models: count } })
    }
  }
  const target = combatSchema.shape.target.safeParse({
    groups: [...groups.values()].map((entry) => entry.group),
    feelNoPain: feelNoPain.length ? Math.min(...feelNoPain) : null,
  })
  return target.success
    ? {
        target: target.data,
        labels: [...groups.values()].map((entry) => entry.labels.join(' · ')),
        keywords: [...groups.values()].map((entry) => entry.keywords),
        error: null,
      }
    : refuse('This unit has missing or unsupported defensive characteristics.')
}

const parsedWeapons = new RecentlyUsed<string, ReturnType<typeof parseWeapon>>(5_000)

/** Everything but how many are carried. */
const parsedWeapon = (profile: Profile, targetKeywords: readonly string[], phase: CombatPhase) =>
  remember(parsedWeapons, JSON.stringify([phase, targetKeywords, profile.name, profile.values, profile.conversion !== undefined]), () =>
    parseWeapon(profile, targetKeywords, phase),
  )

function parseWeapon(profile: Profile, targetKeywords: readonly string[], phase: CombatPhase) {
  const unsupported: string[] = []
  const baseSkill = integer(
    profile.values.find((entry) => entry.kind === (phase === 'ranged' ? 'ballistic-skill' : 'weapon-skill'))?.baseValue,
  )
  const weapon: CombatWeapon = {
    count: 1,
    ...(baseSkill ? { baseSkill } : {}),
    attacks: diceExpression(value(profile, 'attacks') ?? '') ?? { dice: 0, sides: 6, bonus: 0 },
    skill: integer(value(profile, phase === 'ranged' ? 'ballistic-skill' : 'weapon-skill')) ?? 0,
    strength: integer(value(profile, 'strength')) ?? 0,
    ap: integer(printedArmourPenetration(value(profile, 'armour-penetration') ?? '')) ?? 1,
    damage: diceExpression(value(profile, 'damage') ?? '') ?? { dice: 0, sides: 6, bonus: 0 },
    torrent: false,
    lethal: false,
    sustained: 0,
    devastating: false,
    criticalWound: ATTACK_ROLL.criticalOn,
    twinLinked: false,
    ignoresCover: false,
    psychic: false,
    blast: 0,
    rapidFire: 0,
    melta: 0,
    heavy: false,
    lance: false,
  }
  const range = Number.parseInt(value(profile, 'range') ?? '', 10)
  if (phase === 'ranged' && range > 0) weapon.range = range
  const seen = new Set<string>()
  const keywords = characteristic(profile, 'keywords')
  for (const [index, { label: written, ability }] of weaponKeywordOccurrences(keywords).entries()) {
    if (!ability) {
      unsupported.push(written)
      continue
    }
    if (!combatKeywordApplies(ability, targetKeywords)) continue
    const { kind } = ability
    if (seen.has(kind)) {
      if (kind !== 'close-quarters') unsupported.push(`${written} (multiple instances)`)
      continue
    }
    seen.add(kind)
    switch (kind) {
      case 'torrent':
        weapon.torrent = true
        weapon.skill ||= 2
        break
      case 'lethal hits':
        weapon.lethal = true
        break
      case 'sustained hits':
        weapon.sustained = ability.amount!
        break
      case 'devastating wounds':
        weapon.devastating = true
        break
      case 'twin-linked':
        weapon.twinLinked = true
        break
      case 'ignores cover':
        weapon.ignoresCover = true
        break
      case 'indirect fire':
        weapon.indirectFire = true
        break
      case 'psychic':
        weapon.psychic = true
        break
      case 'blast':
        weapon.blast = Number(ability.amount)
        break
      case 'cleave':
        weapon.cleave = Number(ability.amount)
        break
      case 'one shot':
        weapon.oneShot = true
        break
      case 'rapid fire':
        weapon.rapidFire = ability.amount!
        break
      case 'melta':
        weapon.melta = ability.amount!
        break
      case 'heavy':
        weapon.heavy = true
        break
      case 'lance':
        weapon.lance = true
        break
      case 'anti':
        weapon.criticalWound = ability.critical!
        break
      case 'conversion':
        if (keywords?.mechanics?.[index] && !profile.conversion) unsupported.push(written)
        else weapon.conversion = 'successfulCriticalHit'
        break
      case 'assault':
      case 'close-quarters':
      case 'extra attacks':
      case 'hazardous':
      case 'precision':
      case 'harpooned':
        break
    }
  }
  const parsed = combatSchema.shape.weapons.element.safeParse(weapon)
  return {
    weapon,
    unsupported,
    valid: parsed.success && weapon.attacks.dice + weapon.attacks.bonus > 0 && weapon.damage.dice + weapon.damage.bonus > 0,
  }
}

/** Each by its printed keyword (`KEYWORD_EFFECTS_NOT_MODELLED`). */
export const keywordEffectsNotModelled = (profile: Profile) =>
  weaponKeywordOccurrences(characteristic(profile, 'keywords')).flatMap(({ label: keyword, ability }) => {
    const kind = ability?.kind
    const effect = kind && KEYWORD_EFFECTS_NOT_MODELLED[kind]
    return effect ? [{ keyword, effect }] : []
  })

/** By the Conversion variant VS Data types for the profile: its distance, its roll, and whether that roll must also hit. */
function conversionOf(sheet: Datasheet, profile: Profile): Pick<CombatWeapon, 'conversion' | 'conversionAt'> {
  const typed = profile.conversion
  if (!typed) return savedConversion(sheet, profile)
  return {
    conversion: typed.successfulRequired ? 'successfulCriticalHit' : 'criticalHit',
    conversionAt: { beyondInches: typed.beyondInches, criticalHit: typed.criticalHit },
  }
}

const CONVERSION_WITHOUT_SUCCESS = 'conversion-12-without-success'
/**
 * Only a profile without VS Data's typed variant reads Conversion this way: one on a sheet a battle froze before profiles held it, one a
 * catalogue compacted before then serves, or one a device downloaded before. The variant that omits "successful", so a 4 a penalty would
 * fail still crits, is the one its record ID or the catalogue keyword's name says; its distance and roll stay half its Range and a 4+.
 */
function savedConversion(sheet: Datasheet, profile: Profile): Pick<CombatWeapon, 'conversion'> {
  const ignoresFailure =
    profile.keywordRecords?.CONVERSION === CONVERSION_WITHOUT_SUCCESS ||
    sheet.keywordRules.some(({ name }) => joinKey(name) === joinKey('Conversion (Thunderkyn)'))
  return ignoresFailure ? { conversion: 'criticalHit' } : {}
}

export function combatWeapons(sheet: Datasheet, targetKeywords: readonly string[], phase: CombatPhase) {
  return datasheetProfilesByKind(sheet)[phase].map((profile) => {
    const { weapon, unsupported, valid: characteristics } = parsedWeapon(profile, targetKeywords, phase)
    const count = profile.count ?? 0
    const valid = characteristics && Number.isInteger(count) && count >= 1 && count <= 100
    return {
      profile,
      weapon:
        valid && !unsupported.length
          ? {
              ...weapon,
              count,
              ...(weapon.conversion ? conversionOf(sheet, profile) : {}),
            }
          : null,
      error: unsupported.length
        ? `Unsupported: ${unsupported.join(', ')}.`
        : valid
          ? null
          : 'Missing or unsupported weapon characteristics or count.',
    }
  })
}

type WeaponOption = { value: string; label: string; savedLabel?: string }
export type CombatWeaponChoice = { key: string; label: string; value: string; options: WeaponOption[] }

/** Match preferences saved before typed weapon choices used the occurrence as their value. */
export const preferredWeaponOption = (options: readonly WeaponOption[], saved: string | undefined) =>
  saved === undefined
    ? undefined
    : (options.find((option) => option.value === saved) ?? options.find((option) => option.savedLabel === saved))

export const SHOOTING_TYPE_KEY = 'ranged:shooting-type'
const SHOOTING_TYPES = {
  normal: 'Normal',
  'engaged-target': 'Normal, target engaged',
  assault: 'Assault (advanced this turn)',
  'close-quarters': 'Close-quarters (engaged)',
} as const
type ShootingType = keyof typeof SHOOTING_TYPES

const has = (profile: Profile, keyword: string) =>
  weaponKeywordOccurrences(characteristic(profile, 'keywords')).some(({ ability }) => ability?.kind === keyword)
/**
 * Only a sheet saved before profiles held VS Data's typed targets, as a battle froze, names them alone, as
 * "Melta Rifle HUNTER:Monster/Vehicle".
 */
const savedHunterTargets = (profile: Profile) => hunterTargets(profile.name)
const huntedBy = (profile: Profile) => (profile.unrestrictedTargets ? null : (profile.onlyAgainst ?? savedHunterTargets(profile)))
/** A Hunter profile may target only a unit with a keyword it is limited to. */
const huntsTarget = (profile: Profile, targetKeywords: readonly string[]) => {
  const hunted = huntedBy(profile)
  return !hunted || hunted.some((keyword) => targetKeywords.some((target) => normalized(target) === normalized(keyword)))
}
const namesMonsterOrVehicle = (keywords: readonly string[]) =>
  keywords.some((keyword) => ['monster', 'vehicle'].includes(normalized(keyword)))

const canFire = (sheet: Datasheet, profile: Profile, type: ShootingType) => {
  if (type === 'assault') return has(profile, 'assault')
  if (type === 'engaged-target') return !has(profile, 'blast')
  if (type === 'close-quarters') return namesMonsterOrVehicle(sheet.keywords) ? !has(profile, 'blast') : has(profile, 'close-quarters')
  return true
}

/** Null when that type cannot use the weapon. */
export function weaponInShootingType<Weapon extends Pick<CombatWeapon, 'hitModifier' | 'conversion'>>(
  sheet: Datasheet,
  profile: Profile,
  weapon: Weapon,
  type: ShootingType,
) {
  if (!canFire(sheet, profile, type)) return null
  const penalised =
    type === 'engaged-target' || (type === 'close-quarters' && namesMonsterOrVehicle(sheet.keywords) && !has(profile, 'close-quarters'))
  // An engaged target is never beyond Conversion's distance.
  const eligible = type === 'close-quarters' ? { ...weapon, conversion: undefined } : weapon
  return penalised ? { ...eligible, hitModifier: (eligible.hitModifier ?? 0) - 1 } : eligible
}

/** A unit shoots with one type, so what it may choose is what any member allows, and a saved type it cannot use is normal shooting. */
export function resolveShootingType(
  members: readonly { sheet: Datasheet; carriers: readonly CombatCarrier[] }[],
  targetKeywords: readonly string[],
  preferences: Readonly<Record<string, string>>,
  /** A type of its own that every weapon fires in. */
  snapShooting: boolean,
): { types: ShootingType[]; chosen: ShootingType } {
  if (snapShooting) return { types: ['normal'], chosen: 'normal' }
  const carried = members.flatMap(({ sheet, carriers }) =>
    datasheetProfilesByKind(sheet).ranged.filter((profile) =>
      carriers.some(({ weapons }) => weapons.some((piece) => combatEquipmentMatches(piece, profile))),
    ),
  )
  const types: ShootingType[] = [
    'normal',
    ...(namesMonsterOrVehicle(targetKeywords) ? (['engaged-target'] as const) : []),
    ...(carried.some((profile) => has(profile, 'assault')) ? (['assault'] as const) : []),
    ...(members.some(({ sheet }) => namesMonsterOrVehicle(sheet.keywords)) || carried.some((profile) => has(profile, 'close-quarters'))
      ? (['close-quarters'] as const)
      : []),
  ]
  return { types, chosen: types.find((type) => type === preferences[SHOOTING_TYPE_KEY]) ?? 'normal' }
}

export const shootingTypeChoice = (types: readonly ShootingType[], chosen: ShootingType): CombatWeaponChoice => ({
  key: SHOOTING_TYPE_KEY,
  label: 'Shooting type',
  value: chosen,
  options: types.map((type) => ({ value: type, label: SHOOTING_TYPES[type] })),
})

type Choose = (key: string, label: string, options: WeaponOption[], fallback?: WeaponOption) => string | undefined

/** The sheet whose weapons keep one of each set of alternative abilities, as the player chose. */
function withChosenAbilities(sheet: Datasheet, targetKeywords: readonly string[], phase: CombatPhase, choose: Choose): Datasheet {
  return {
    ...sheet,
    profiles: sheet.profiles.map((profile) => ({
      ...profile,
      values: profile.values.map((entry) => {
        if (datasheetProfileKind(profile.type) !== `${phase}-weapon` || datasheetCharacteristicKind(entry.name) !== 'keywords') return entry
        const keywords = uniqueBy(weaponKeywordOccurrences(entry), ({ label, mechanic, index }) => (mechanic ? index : label))
        const applying = keywords.flatMap(({ ability, ...occurrence }) =>
          ability && combatKeywordApplies(ability, targetKeywords) ? [{ ...occurrence, ability }] : [],
        )
        const groups = groupBy(applying, ({ ability }) => ability.kind)
        const omitted = new Set<number>()
        for (const [kind, alternatives] of groups) {
          if (alternatives.length < 2 || kind === 'close-quarters') continue
          // Alternatives that differ only in which targets they reach do the same against this one and are no choice.
          const distinct = uniqueBy(alternatives, ({ ability: { target, ...effect } }) =>
            JSON.stringify(kind === 'anti' ? { ...effect, target } : effect),
          )
          const valueOf = ({ mechanic, ability, label }: (typeof alternatives)[number]) =>
            mechanic ? `keyword:${JSON.stringify(ability)}` : label
          const selected = choose(
            `${phase}:ability:${profile.id}:${kind}`,
            `${profile.name} · Weapon ability`,
            distinct.map((occurrence) => ({
              value: valueOf(occurrence),
              label: occurrence.label,
              ...(occurrence.mechanic ? { savedLabel: occurrence.label } : {}),
            })),
          )
          const kept = distinct.find((occurrence) => valueOf(occurrence) === selected)
          for (const { index } of alternatives) if (index !== kept?.index) omitted.add(index)
        }
        return omitted.size
          ? withWeaponKeywordOccurrences(
              entry,
              keywords.filter(({ index }) => !omitted.has(index)),
            )
          : entry
      }),
    })),
  }
}

export function combatPlan(
  sheet: Datasheet,
  carriers: readonly CombatCarrier[],
  targetKeywords: readonly string[],
  phase: CombatPhase,
  preferences: Readonly<Record<string, string>> = {},
  excluded: ReadonlySet<string> = new Set(),
  shootingType: ShootingType = 'normal',
) {
  const counts = new Map<string, number>()
  const choices: CombatWeaponChoice[] = []
  const errors: string[] = []
  // Its Hunter targets are written one way whichever source printed it.
  const optionOf = (profile: Profile) => ({ value: profile.id, label: printedWeaponName(profile.name) })
  const asOption = (entry: { profile: Profile } | undefined) => entry && optionOf(entry.profile)
  const choose: Choose = (key, label, options, fallback = options[0]) => {
    const selected = preferredWeaponOption(options, preferences[key]) ?? fallback
    if (selected && options.length > 1) choices.push({ key, label, options, value: selected.value })
    return selected?.value
  }
  const profiles = combatWeapons(withChosenAbilities(sheet, targetKeywords, phase, choose), targetKeywords, phase)
  const unrestricted = namesMonsterOrVehicle(sheet.keywords)
  const accounted = new Map<string, number>()
  const idleModes = new Set<string>()
  for (const [at, carrier] of carriers.entries()) {
    const equipment = carrier.weapons.flatMap((piece) => {
      // In the order the carrier holds them, then sheet order, never by name or ID, which differ between a unit's catalogue and VS Data
      // builds.
      const held = (id: string) => {
        const listed = piece.profileIds?.indexOf(id) ?? -1
        return listed < 0 ? (piece.profileIds?.length ?? 0) : listed
      }
      const carried = profiles
        .filter(({ profile }) => combatEquipmentMatches(piece, profile))
        .toSorted((left, right) => held(left.profile.id) - held(right.profile.id))
      for (const { profile } of carried) accounted.set(profile.id, (accounted.get(profile.id) ?? 0) + piece.count)
      const modes = carried.filter(({ profile }) => huntsTarget(profile, targetKeywords))
      if (!modes.length) return []
      const modeKey = `${phase}:${at}:${wargearBaseName(piece.name, true)}`
      const selected = choose(
        modeKey,
        `${carrier.name} · ${piece.name}`,
        modes.map(({ profile }) => optionOf(profile)),
        // A Hunter mode left here names this target, so it is the mode made for it.
        asOption(modes.find(({ profile }) => huntedBy(profile)) ?? modes[0]),
      )
      const mode = modes.find(({ profile }) => profile.id === selected)!
      return [{ ...mode, count: piece.count, modeKey }]
    })
    const attacking = new Set<string>()
    const add = (entry: (typeof equipment)[number], count = entry.count) => {
      if (
        entry.weapon?.oneShot &&
        choose(`${phase}:${at}:${entry.profile.id}:one-shot`, `${carrier.name} · ${entry.profile.name}`, [
          { value: 'available', label: 'One Shot available' },
          { value: 'spent', label: 'Already fired' },
        ]) === 'spent'
      )
        return
      if (count > 0) {
        attacking.add(entry.modeKey)
        counts.set(entry.profile.id, (counts.get(entry.profile.id) ?? 0) + count)
      }
    }
    if (phase === 'ranged') {
      const allowed = equipment.filter(({ profile }) => canFire(sheet, profile, shootingType))
      if (shootingType === 'close-quarters') {
        allowed.forEach((entry) => add(entry))
      } else {
        const ordinary = allowed.filter(({ profile }) => !has(profile, 'close-quarters'))
        const close = allowed.filter(({ profile }) => has(profile, 'close-quarters'))
        const group = choose(`ranged:${at}:group`, `${carrier.name} shooting`, [
          ...(ordinary.length ? [{ value: 'ordinary', label: 'Ranged weapons' }] : []),
          ...(close.length && !unrestricted ? [{ value: 'close', label: 'Close-Quarters weapons' }] : []),
        ])
        const selected = unrestricted ? allowed : group === 'close' ? close : ordinary
        selected.forEach((entry) => add(entry))
      }
    } else {
      if (carrier.unitWide && equipment.length) {
        errors.push(`${carrier.name}: melee allocation needs individual model ownership.`)
        continue
      }
      const normal = equipment.filter(({ profile }) => !has(profile, 'extra attacks'))
      const partial = normal.filter((entry) => entry.count < carrier.models)
      if (partial.length > 1) errors.push(`${carrier.name}: melee allocation needs individual model ownership.`)
      const everyModel = normal.filter((entry) => entry.count >= carrier.models)
      // A weapon only some models carry is theirs to fight with; else the carrier's first.
      const selected = choose(
        `melee:${at}:weapon`,
        `${carrier.name} melee`,
        [...partial, ...everyModel].map(({ profile }) => optionOf(profile)),
      )
      const main = normal.find(({ profile }) => profile.id === selected)
      if (main) {
        add(main, Math.min(main.count, carrier.models))
        const remainder = carrier.models - main.count
        const fallback = everyModel[0]
        if (remainder > 0 && fallback) add(fallback, remainder)
      }
      equipment.filter(({ profile }) => has(profile, 'extra attacks')).forEach((entry) => add(entry))
    }
    for (const { modeKey } of equipment) if (!attacking.has(modeKey)) idleModes.add(modeKey)
  }
  for (const { profile } of profiles) {
    if (accounted.get(profile.id) !== profile.count) errors.push(`${profile.name}: equipped weapons could not be matched to their models.`)
  }
  const used = profiles.flatMap((entry) => {
    const count = counts.get(entry.profile.id) ?? 0
    if (!count) return []
    return [
      {
        ...entry,
        count,
        weapon: phase === 'ranged' && entry.weapon ? weaponInShootingType(sheet, entry.profile, entry.weapon, shootingType) : entry.weapon,
      },
    ]
  })
  const active = used.filter((entry) => !excluded.has(wargearKey(entry.profile.name, true)))
  for (const entry of active) if (entry.error) errors.push(`${entry.profile.name}: ${entry.error}`)
  return {
    used,
    active,
    choices: choices.filter((choice) => !idleModes.has(choice.key)),
    errors: [...new Set(errors)],
    weapons: active.flatMap(({ weapon, count }) => (weapon ? [{ ...weapon, count }] : [])),
  }
}
