import type { StructuredDatasheetProfile } from './datasheet'
import { normalizeCombatKeyword } from './combatKeywords'
import { type Wargear, wargearKey } from './wargearNames'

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
  /** The model's own keywords, which an ability limited to some models in the unit is checked against. */
  keywords?: string[]
  /** How many of these models hold each ability profile their wargear gives, which a rule's bearer-only effects reach. */
  abilities?: Record<string, number>
  /** How many of the pieces bringing each ability each of these models carries, where more than one, as two Shield Drones. */
  copies?: Record<string, number>
  unitWide?: boolean
}

export const combatEquipmentMatches = (piece: CombatEquipment, profile: Pick<StructuredDatasheetProfile, 'id' | 'name'>) =>
  piece.profileIds ? piece.profileIds.includes(profile.id) : wargearKey(piece.name, true) === wargearKey(profile.name, true)

type ModelProfile = Pick<StructuredDatasheetProfile, 'id' | 'name'>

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
  return where((profile) => carrier.modelProfileIds!.includes(profile.id))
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
