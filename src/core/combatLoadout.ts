import type { StructuredDatasheetProfile } from './datasheet'
import { normalizeCombatKeyword } from './combatKeywords'
import { type Wargear, wargearKey } from './wargearNames'

/** `wargear` holds the VS Data wargear a VS pick's weapon is, which finds its stat lines by ID rather than by name. */
type CombatEquipment = Wargear & { profileIds?: string[]; wargear?: string[] }
export type CombatCarrier = {
  name: string
  /** For a VS pick, whose models defend on their own stat line (`vsDefenderLines`). */
  model?: string
  /** The original VS build's carrier identity. Temporary weapon changes leave it alone. */
  loadout?: string
  models: number
  weapons: CombatEquipment[]
  modelProfileIds?: string[]
  /** For a VS pick, the `Datasheet['defence']` lines these defend on, which only the defender's target reads. */
  defenceProfileIds?: string[]
  /** Checked by an ability limited to some models in the unit. */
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

/** Moves a VS pick's carrier onto the lines it defends on (`defenceProfileIds`). */
export const defendingCarrier = (carrier: CombatCarrier): CombatCarrier =>
  carrier.defenceProfileIds ? { ...carrier, modelProfileIds: carrier.defenceProfileIds } : carrier

export function carrierModelProfiles(carrier: CombatCarrier, profiles: readonly ModelProfile[]) {
  const where = (matches: (profile: ModelProfile) => boolean) => profiles.flatMap((profile, index) => (matches(profile) ? [index] : []))
  if (!carrier.modelProfileIds) {
    const named = where((profile) => normalizeCombatKeyword(profile.name) === normalizeCombatKeyword(carrier.name))
    // A datasheet printing one profile prints it for every model, as the Corsair Voidreavers' one line is their Felarch's too.
    return named.length || profiles.length !== 1 ? named : [0]
  }
  return where((profile) => carrier.modelProfileIds!.includes(profile.id))
}

export const carriedCount = (carrier: CombatCarrier, profile: Pick<StructuredDatasheetProfile, 'id' | 'name'>) =>
  carrier.weapons.reduce((sum, piece) => sum + (combatEquipmentMatches(piece, profile) ? piece.count : 0), 0)

/**
 * An ID once for each copy: a weapon counts its line's copies, so one model holds that over the line's models, rounded down and at least
 * one, while a unit's own wargear (`models` 0) counts its own.
 */
const modelWargear = (carrier: CombatCarrier) =>
  carrier.weapons.flatMap((weapon) =>
    (weapon.wargear ?? []).flatMap((id) => Array<string>(Math.max(1, Math.floor(weapon.count / Math.max(1, carrier.models)))).fill(id)),
  )

/** Settles a rule's choice that needs some wargear (`CombatRule.carried`). */
export const carriedWargear = (carriers: readonly CombatCarrier[]) => carriers.map(modelWargear)

/** By VS Data ID, for a choice that needs some (`CombatRuleChoice.carries`). */
export const carriesNeeded = ({
  carries,
  carriesCounts,
}: {
  carries?: readonly string[]
  carriesCounts?: Readonly<Record<string, number>>
}) => carries && Object.fromEntries(carries.map((id) => [id, carriesCounts?.[id] ?? 1]))

/** `held` lists an ID once for each copy (`carriedWargear`). */
export const carriesAll = (held: readonly string[], needed: Readonly<Record<string, number>>) =>
  Object.entries(needed).every(([id, count]) => held.filter((piece) => piece === id).length >= count)

/** Undefined where no carrier names its VS Data wargear, as a catalogue pick's, which leaves the choice the player's. */
export const carrierCarries = (carriers: readonly CombatCarrier[], needed: Readonly<Record<string, number>>) =>
  carriers.some((carrier) => carrier.weapons.some((weapon) => weapon.wargear?.length))
    ? (carrier: CombatCarrier) => carriesAll(modelWargear(carrier), needed)
    : undefined
