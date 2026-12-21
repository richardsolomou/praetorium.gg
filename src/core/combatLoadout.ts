import { groupBy } from './collections'
import { definitionAndTarget, linkedProfile, type CatalogueIndex, type Definition, type Profile, resolve } from './catalogue'
import type { StructuredDatasheetProfile } from './datasheet'
import { fieldedCount, fieldedPerStored, isCollectiveGroup } from './collective'
import { datasheetProfileKind, weaponPhase } from './datasheetStructure'
import { normalizeCombatKeyword } from './combatKeywords'
import { withoutFactionPrefix } from './name'
import { selectionCountBoundsAt, type EvaluateOptions, type Selection } from './evaluate'
import { wargearOf, type Wargear } from './wargear'
import { wargearKey } from './wargearNames'

/** `wargear` holds the VS Data wargear a VS pick's weapon is, which finds its stat lines by ID rather than by name. */
type CombatEquipment = Wargear & { profileIds?: string[]; wargear?: string[] }
export type CombatCarrier = {
  name: string
  /** The VS Data model these are, for a VS pick, whose own stat line they defend on (`vsDefenderLines`). */
  model?: string
  models: number
  weapons: CombatEquipment[]
  modelProfileIds?: string[]
  /** For a VS pick, the VS Data lines (`Datasheet['defence']`) these defend on, which only the defender's target reads. */
  defenceProfileIds?: string[]
  /** Those profiles' names and characteristics, which find the profile a datasheet merged an equal one into. */
  modelProfileStats?: string[]
  /** The model's own keywords, which an ability limited to some models in the unit is checked against. */
  keywords?: string[]
  /** How many of these models hold each ability profile their wargear gives, which a rule's bearer-only effects reach. */
  abilities?: Record<string, number>
  /** How many of the pieces bringing each ability each of these models carries, where more than one, as two Shield Drones. */
  copies?: Record<string, number>
  unitWide?: boolean
}

export const referenceOnlyWeapon = (name: string) => /\(ref\.?\s*only\)/i.test(name)

export const combatEquipmentMatches = (piece: CombatEquipment, profile: Pick<StructuredDatasheetProfile, 'id' | 'name'>) =>
  piece.profileIds ? piece.profileIds.includes(profile.id) : wargearKey(piece.name, true) === wargearKey(profile.name, true)

const profileStats = (name: string, values: readonly string[]) => JSON.stringify([normalizeCombatKeyword(name), ...values])

type ModelProfile = Pick<StructuredDatasheetProfile, 'id' | 'name'> & { values: readonly { value: string; baseValue?: string }[] }

/** A VS pick's carrier as it stands on the `defence` lines it defends on (`defenceProfileIds`), else as it is. */
export const defendingCarrier = (carrier: CombatCarrier): CombatCarrier =>
  carrier.defenceProfileIds ? { ...carrier, modelProfileIds: carrier.defenceProfileIds } : carrier

/** The indexes of the datasheet's model profiles a carrier's models use. */
export function carrierModelProfiles(carrier: CombatCarrier, profiles: readonly ModelProfile[]) {
  const where = (matches: (profile: ModelProfile) => boolean) => profiles.flatMap((profile, index) => (matches(profile) ? [index] : []))
  if (!carrier.modelProfileIds) {
    const named = where((profile) => normalizeCombatKeyword(profile.name) === normalizeCombatKeyword(carrier.name))
    // A datasheet printing one profile prints it for every model, as the Corsair Voidreavers' one line is their Felarch's too.
    return named.length || profiles.length !== 1 ? named : [0]
  }
  const byId = where((profile) => carrier.modelProfileIds!.includes(profile.id))
  if (byId.length) return byId
  // A datasheet shows equal profiles once, keeping only one of their ids.
  const byStats = where((profile) =>
    Boolean(
      carrier.modelProfileStats?.includes(
        profileStats(
          profile.name,
          // A characteristic the datasheet adds, such as a granted invulnerable save, has an empty base the raw profile omits.
          profile.values.map((value) => value.baseValue ?? value.value).filter(Boolean),
        ),
      ),
    ),
  )
  if (byStats.length) return byStats
  // Where the datasheet prints VS Data's values in place of the raw profile's, the one profile of the model's name is its.
  const names = new Set((carrier.modelProfileStats ?? []).map((stats) => (JSON.parse(stats) as string[])[0]))
  const named = where((profile) => names.has(normalizeCombatKeyword(profile.name)))
  return named.length === 1 ? named : byStats
}

/** How many of a weapon profile one carrier holds. */
export const carriedCount = (carrier: CombatCarrier, profile: Pick<StructuredDatasheetProfile, 'id' | 'name'>) =>
  carrier.weapons.reduce((sum, piece) => sum + (combatEquipmentMatches(piece, profile) ? piece.count : 0), 0)

/**
 * The VS Data wargear one model of a carrier holds, an ID once for each copy, as Devoted to Pain needs two macro-scalpels
 * on one Talos. A weapon counts its line's copies, so one model holds that over the line's models, rounded down and at
 * least one; a unit's own wargear (`models` 0) counts its own.
 */
const modelWargear = (carrier: CombatCarrier) =>
  carrier.weapons.flatMap((weapon) =>
    (weapon.wargear ?? []).flatMap((id) => Array<string>(Math.max(1, Math.floor(weapon.count / Math.max(1, carrier.models)))).fill(id)),
  )

/**
 * The VS Data wargear one model of each carrier holds (`modelWargear`), which settles a rule's choice that needs some
 * (`CombatRule.carried`).
 */
export const carriedWargear = (carriers: readonly CombatCarrier[]) => carriers.map(modelWargear)

/** The copies of each piece, by VS Data ID, one model needs for a choice that needs some (`CombatRuleChoice.carries`). */
export const carriesNeeded = ({
  carries,
  carriesCounts,
}: {
  carries?: readonly string[]
  carriesCounts?: Readonly<Record<string, number>>
}) => carries && Object.fromEntries(carries.map((id) => [id, carriesCounts?.[id] ?? 1]))

/** Whether the wargear one model holds, an ID once for each copy (`carriedWargear`), has as many of each piece as needed. */
export const carriesAll = (held: readonly string[], needed: Readonly<Record<string, number>>) =>
  Object.entries(needed).every(([id, count]) => held.filter((piece) => piece === id).length >= count)

/**
 * Whether each model of a carrier holds as many of each piece as needed, or undefined where no carrier names its VS Data
 * wargear, as a catalogue pick's, which leaves the choice the player's.
 */
export const carrierCarries = (carriers: readonly CombatCarrier[], needed: Readonly<Record<string, number>>) =>
  carriers.some((carrier) => carrier.weapons.some((weapon) => weapon.wargear?.length))
    ? (carrier: CombatCarrier) => carriesAll(modelWargear(carrier), needed)
    : undefined

function definitionProfiles(definition: Definition, index: CatalogueIndex): Profile[] {
  const found = new Map<string, Profile>()
  const add = (profile: Profile) => {
    found.set(profile.id, profile)
  }
  for (const source of definitionAndTarget(definition, index)) {
    source.profiles?.forEach(add)
    for (const link of source.infoLinks ?? []) {
      const shared = index.shared.get(link.targetId)
      if (shared && 'typeName' in shared) add(linkedProfile(link, shared))
    }
  }
  return [...found.values()]
}

export function weaponProfiles(definition: Definition, index: CatalogueIndex): Profile[] {
  return definitionProfiles(definition, index).filter((profile) => {
    return weaponPhase(profile.typeName ?? '') !== null && !referenceOnlyWeapon(profile.name ?? '')
  })
}

function profileEquipment(profiles: readonly Profile[], count: number, name?: string): CombatEquipment[] {
  const groups = groupBy(profiles, (profile) => wargearKey(profile.name ?? profile.id, true))
  return [...groups.values()].map((group) => ({
    name: groups.size === 1 && name ? name : (group[0]!.name ?? group[0]!.id),
    count,
    profileIds: group.map((profile) => profile.id),
  }))
}

/**
 * How many of a carrier's models hold each ability profile of the wargear selections its `holders` take, each holder
 * standing for the carrier's `models`. A piece stored once per model is held by every model it is stored under.
 */
function heldAbilities(holders: readonly Selection[], index: CatalogueIndex, models: number): Pick<CombatCarrier, 'abilities'> {
  const found: Record<string, number> = {}
  const walk = (node: Selection, carried: number, perStored: number) => {
    const definition = index.definitions.get(node.id)
    if (!definition) return
    const within = fieldedPerStored(definition, index, node.count ?? 1, carried, perStored)
    for (const child of node.selections ?? []) {
      const held = index.definitions.get(child.id)
      const count = held ? fieldedCount(held, definition, index, child.count ?? 1, carried, within) : 0
      if (!held || count <= 0) continue
      for (const profile of definitionProfiles(held, index))
        if (datasheetProfileKind(profile.typeName ?? '') === 'rule') found[profile.id] = Math.min(models, (found[profile.id] ?? 0) + count)
      walk(child, count, within)
    }
  }
  for (const holder of holders) walk(holder, models, 1)
  return Object.keys(found).length ? { abilities: found } : {}
}

function equippedWeapons(selection: Selection, index: CatalogueIndex, models: number, skipModels = false): CombatEquipment[] {
  const found: CombatEquipment[] = []
  // The selection stands for `models` of what it stores, which scales the totals it holds.
  const walk = (node: Selection, carried: number, perStored: number) => {
    const definition = index.definitions.get(node.id)
    if (!definition) return
    const target = resolve(definition, index)
    if (skipModels && target.type === 'model') return
    found.push(...profileEquipment(weaponProfiles(definition, index), carried, target.name ?? node.id))
    const within = fieldedPerStored(definition, index, node.count ?? 1, carried, perStored)
    for (const child of node.selections ?? []) {
      const stored = child.count ?? 1
      if (stored > 0) walk(child, fieldedCount(index.definitions.get(child.id), definition, index, stored, carried, within), within)
    }
  }
  walk(selection, models, 1)
  return found.length ? found : wargearOf(selection, index, models)
}

/** Preserve model ownership before the datasheet merges equal weapon profiles. */
export function combatCarriers(selection: Selection, index: CatalogueIndex, options: EvaluateOptions = {}): CombatCarrier[] {
  const found: CombatCarrier[] = []
  const unitProfiles = (id: string) => {
    const definition = index.definitions.get(id)
    return definition
      ? definitionProfiles(definition, index).filter((profile) => datasheetProfileKind(profile.typeName ?? '') === 'unit')
      : []
  }
  const visit = (node: Selection, path: string[]) => {
    if ((node.count ?? 1) <= 0) return
    const definition = index.definitions.get(node.id)
    const target = definition && resolve(definition, index)
    if (target?.type === 'model') {
      const models = node.count ?? 1
      let own = unitProfiles(node.id)
      // A model without a profile of its own uses the one profile written on the unit or group holding it.
      if (!own.length) {
        const held = [selection.id, ...path.slice(0, -1)].map(unitProfiles).findLast((profiles) => profiles.length)
        if (held?.length === 1) own = held
      }
      const modelProfileIds = own.map((profile) => profile.id)
      const modelProfileStats = own.map((profile) =>
        profileStats(
          profile.name ?? '',
          (profile.characteristics ?? []).flatMap((value) => (value.name && value.$text ? [value.$text] : [])),
        ),
      )
      const keywords = [
        ...new Set(
          [definition!, target].flatMap((source) =>
            (source.categoryLinks ?? []).flatMap((link) => {
              const name = link.name ?? index.categories.get(link.targetId)?.name
              return name ? [withoutFactionPrefix(name)] : []
            }),
          ),
        ),
      ]
      const identity = {
        ...(modelProfileIds.length ? { modelProfileIds, modelProfileStats } : {}),
        ...(keywords.length ? { keywords } : {}),
      }
      const mixed = (node.selections ?? []).filter((child) => {
        const group = index.definitions.get(child.id)
        return group && isCollectiveGroup(group, index) && (child.selections ?? []).filter((entry) => (entry.count ?? 1) > 0).length > 1
      })
      const group = mixed.length === 1 ? mixed[0] : undefined
      const allocated = group?.selections?.filter((entry) => (entry.count ?? 1) > 0) ?? []
      const shared = { ...node, selections: node.selections?.filter((child) => child !== group) }
      const sharedWeapons = group ? equippedWeapons(shared, index, models) : []
      const sharedAbilities = group ? Object.values(heldAbilities([shared], index, models).abilities ?? {}) : []
      // One exclusive choice fixes ownership; independent partial choices cannot be correlated. Shared wargear, a weapon or
      // one that only gives an ability, as a collective shield, splits across the choices only where every model holds as
      // many, so no choice's models hold part of one.
      const separate =
        group &&
        allocated.reduce((total, entry) => total + (entry.count ?? 1), 0) === models &&
        sharedWeapons.every((weapon) => weapon.count % models === 0) &&
        sharedAbilities.every((held) => held % models === 0) &&
        selectionCountBoundsAt(selection, [...path, group.id], index, options)?.maximum === 1
      if (separate)
        for (const entry of allocated) {
          const count = entry.count ?? 1
          found.push({
            name: target.name ?? node.id,
            ...identity,
            ...heldAbilities([shared, { ...group, selections: [entry] }], index, count),
            models: count,
            weapons: [
              ...sharedWeapons.map((weapon) => ({ ...weapon, count: (weapon.count / models) * count })),
              ...equippedWeapons({ ...group, selections: [entry] }, index, count),
            ],
          })
        }
      else
        found.push({
          name: target.name ?? node.id,
          ...identity,
          ...heldAbilities([node], index, models),
          models,
          weapons: equippedWeapons(node, index, models),
        })
      return
    }
    node.selections?.forEach((child) => visit(child, [...path, child.id]))
  }
  visit(selection, [])
  const definition = index.definitions.get(selection.id)
  const name = (definition && resolve(definition, index).name) ?? selection.id
  if (!found.length) return [{ name, models: 1, weapons: equippedWeapons(selection, index, 1) }]
  const owned = new Set(found.flatMap((carrier) => carrier.weapons.flatMap((weapon) => weapon.profileIds ?? [])))
  const intrinsic = definition ? weaponProfiles(definition, index).filter((profile) => !owned.has(profile.id)) : []
  for (const carrier of found) {
    carrier.weapons.push(...profileEquipment(intrinsic, carrier.models))
  }
  const unitSelection = {
    ...selection,
    selections: selection.selections?.filter((child) => {
      const childDefinition = index.definitions.get(child.id)
      return !childDefinition || resolve(childDefinition, index).type !== 'model'
    }),
  }
  const unitWeapons = equippedWeapons(unitSelection, index, 1, true).filter((weapon) =>
    weapon.profileIds?.some((id) => !intrinsic.some((profile) => profile.id === id) && !owned.has(id)),
  )
  if (unitWeapons.length) found.push({ name: `${name} equipment`, models: 0, weapons: unitWeapons, unitWide: true })
  return found
}
