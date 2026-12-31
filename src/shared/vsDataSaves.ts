import { ruleSummaryBlocks, type RuleSummary } from '../contracts/rules'
import type { Datasheet } from '../core/datasheet'
import {
  datasheetCharacteristicKind,
  datasheetProfileKind,
  isWrittenInvulnerableSave,
  withInvulnerableColumn,
} from '../core/datasheetStructure'
import { uniqueBy } from '../core/collections'
import type { CombatRule, CombatRuleChoice } from '../core/combatRules'
import type { ProfileSaveEffect } from '../core/combatUnit'
import { vsSaveProfile } from '../core/vsSaveProfile'
import type { VsDataInvulnerableSave, VsDataUnits } from './vsData'
import { plainQuotes } from '../core/text'

type Member = { selected: Datasheet; rules: CombatRule[] }

const VS_DATA_SAVE = 'vs-data-invulnerable:'
const isInvulnerable = (name: string) => datasheetCharacteristicKind(name) === 'invulnerable-save'
type ModelLine = Datasheet['profiles'][number]
type SaveBearer = { profile?: string; model?: string; label: string }

const legacySaveOn = (save: VsDataInvulnerableSave, profile: ModelLine) =>
  !save.model || plainQuotes(save.model) === plainQuotes(profile.name)

const saveOn = (save: VsDataInvulnerableSave, profile: ModelLine) => {
  const id = vsSaveProfile(profile.id)
  return id === undefined ? legacySaveOn(save, profile) : save.profile === id
}

export const summaryWords = (summary: RuleSummary) =>
  ruleSummaryBlocks(summary)
    .flatMap((block) => ('paragraph' in block ? [block.paragraph] : block.items))
    .map((runs) => runs.map((run) => run.text).join(''))
    .join(' ')

/**
 * One `model` alone holds protects that model's carriers alone, and `qualifier` tells it apart from
 * another save of its roll, as the simulator chooses and applies rules by name.
 */
function saveRule(sheet: Datasheet, save: VsDataInvulnerableSave, id: string, bearer?: SaveBearer, qualifier?: string): CombatRule {
  const phases = save.against ? [save.against] : (['ranged', 'melee'] as const)
  const scope = save.against ? `Against ${save.against} attacks` : 'Against every attack'
  const label = save.conditional && save.summary ? summaryWords(save.summary) : scope
  // Frozen rules also carry the old selector for a server deployed before profile saves.
  const legacyModel = bearer && (bearer.model ?? save.model)
  const effect: ProfileSaveEffect = {
    role: 'defender',
    phases: [...phases],
    invulnerable: save.roll,
    ...(bearer?.profile ? { saveProfile: bearer.profile } : {}),
    ...(legacyModel ? { modelKeywords: [legacyModel] } : {}),
  }
  const choices: CombatRuleChoice[] = [{ label, effects: [effect] }]
  // A selection counts from 1, 0 leaving the rule off, as a conditional save is until a player
  // turns it on.
  const defaultChoice = save.conditional ? 0 : 1
  return {
    id,
    name: `Invulnerable save ${save.roll}+${qualifier ? ` (${qualifier})` : ''}`,
    source: sheet.name,
    description: label,
    scope: 'unit',
    reading: { compiled: { choices, defaultChoice }, legacy: choices, legacyDefault: defaultChoice, roles: ['defender'] },
  }
}

/**
 * Matches the line by its own `vs:` ID, an attached member's (`attachedProfilePrefix`), or one its
 * bearers print (`vsBearerLineId`).
 */
export const hasCustomSave = (sheet: Pick<Datasheet, 'customSaves'>, profile: { id: string }) =>
  sheet.customSaves?.some((each) => each === vsSaveProfile(profile.id)) ?? false

/** A line whose save a custom unit sets keeps it. */
export const typedSavesBeside = (sheet: Pick<Datasheet, 'customSaves'>, saves: readonly VsDataInvulnerableSave[] | undefined) =>
  sheet.customSaves?.length ? saves?.filter((save) => !sheet.customSaves!.includes(save.profile)) : saves

export function withSaves<T extends Member>(member: T, served: readonly VsDataInvulnerableSave[] | undefined): T {
  if (member.rules.some((rule) => rule.id.startsWith(VS_DATA_SAVE))) return member
  const saves = typedSavesBeside(member.selected, served)
  const unitProfiles = member.selected.profiles.filter((profile) => datasheetProfileKind(profile.type) === 'unit')
  const typed = unitProfiles.some((profile) => vsSaveProfile(profile.id) !== undefined)
  const rules = typed ? member.rules : member.rules.filter((rule) => !isWrittenInvulnerableSave(rule.name))
  // A save a custom unit sets stands for the catalogue's written one, as VS Data's typed saves do.
  if (!saves?.length) return member.selected.customSaves?.length ? { ...member, rules } : member
  const always = saves.filter((save) => !save.against && !save.conditional)
  // A model's own save is on its profile, so Ibram Gaunt's protects his wounds and not his Ghosts'.
  const savedBy = (profile: ModelLine) =>
    vsSaveProfile(profile.id) !== undefined
      ? always.find((save) => saveOn(save, profile))
      : (always.find((save) => save.model && legacySaveOn(save, profile)) ??
        (unitProfiles.length === 1 ? always[0] : always.find((save) => !save.model)))
  // A model VS Data names otherwise than the datasheet, as its Kill Team Terminator is Garran
  // Branatar, keeps the catalogue's figure.
  const renamed = !typed && always.some((save) => save.model && !unitProfiles.some((profile) => legacySaveOn(save, profile)))
  const selected: Datasheet = {
    ...member.selected,
    profiles: member.selected.profiles.map((profile) => {
      if (datasheetProfileKind(profile.type) !== 'unit' || hasCustomSave(member.selected, profile)) return profile
      const save = savedBy(profile)
      // A stale summary can name another profile. Only a matching record replaces a typed line's save.
      if (!save && (renamed || (vsSaveProfile(profile.id) !== undefined && !saves.some((candidate) => saveOn(candidate, profile)))))
        return profile
      // A save the roster grants, as an enhancement does, stays as the catalogue projects it.
      const projected = profile.values.find((value) => isInvulnerable(value.name) && value.modifiers?.length)
      if (projected) return profile
      const values = profile.values.filter((value) => !isInvulnerable(value.name))
      return { ...profile, values: save ? withInvulnerableColumn(values, { name: 'InSv', value: `${save.roll}+` }) : values }
    }),
  }
  const ruled = saves.filter((save) => save.against || save.conditional)
  // The slot distinguishes separate conditions on old downloads that did not have a condition ID.
  const conditionOf = (save: VsDataInvulnerableSave) =>
    save.conditional ? (save.condition ?? JSON.stringify([save.profile, saves.indexOf(save)])) : ''
  const alike = (left: VsDataInvulnerableSave, right: VsDataInvulnerableSave) =>
    left.roll === right.roll && left.against === right.against && conditionOf(left) === conditionOf(right)
  // A save every profile holds alike, as each Howling Banshee's against melee attacks, reaches the
  // whole unit.
  const heldAlone = (save: VsDataInvulnerableSave) =>
    unitProfiles.length > 1 && !unitProfiles.every((profile) => ruled.some((other) => alike(other, save) && saveOn(other, profile)))
  const bearerOf = (save: VsDataInvulnerableSave): SaveBearer | undefined => {
    if (!heldAlone(save)) return undefined
    const line = unitProfiles.find((profile) => vsSaveProfile(profile.id) === save.profile)
    if (typed) return { profile: save.profile, label: line?.name ?? save.model ?? '' }
    return save.model ? { model: save.model, label: save.model } : undefined
  }
  const bearerKey = (bearer: SaveBearer | undefined) => bearer?.profile ?? bearer?.model
  // A save the unit's lines each print alike is one rule, however many lines print it.
  const placed = uniqueBy(
    ruled
      .filter((save) => !typed || unitProfiles.some((profile) => saveOn(save, profile)))
      .map((save) => ({ save, bearer: bearerOf(save) })),
    ({ save, bearer }) => JSON.stringify([bearerKey(bearer), save.roll, save.against ?? null, conditionOf(save)]),
  )
  // Saves of one roll that differ, by whom or what they protect against, are named apart; alike
  // ones stay one rule.
  const qualifierOf = ({ save, bearer }: (typeof placed)[number]) => {
    const differs = placed.some(
      (other) => other.save.roll === save.roll && (bearerKey(other.bearer) !== bearerKey(bearer) || !alike(other.save, save)),
    )
    if (!differs) return undefined
    // Conditions that differ where all else is alike are counted, the same condition taking the
    // same count.
    const conditions = [
      ...new Set(
        placed
          .filter((other) => other.save.roll === save.roll && other.bearer?.label === bearer?.label && other.save.against === save.against)
          .map((other) => JSON.stringify([bearerKey(other.bearer), conditionOf(other.save)])),
      ),
    ]
    const counted = conditions.length > 1 && String(conditions.indexOf(JSON.stringify([bearerKey(bearer), conditionOf(save)])) + 1)
    return [bearer?.label, save.against, save.conditional && 'conditional', counted].filter(Boolean).join(', ')
  }
  // By its profile and attacks, counted where several share both, so a player turns each on alone.
  const idOf = ({ save }: (typeof placed)[number]) => `${VS_DATA_SAVE}${save.profile}:${save.against ?? ''}`
  const ids = placed.map((entry, at) => {
    const sharing = placed.flatMap((other, index) => (idOf(other) === idOf(entry) ? [index] : []))
    return sharing.length > 1 ? `${idOf(entry)}:${sharing.indexOf(at) + 1}` : idOf(entry)
  })
  return {
    ...member,
    selected,
    rules: [...rules, ...placed.map((entry, at) => saveRule(member.selected, entry.save, ids[at]!, entry.bearer, qualifierOf(entry)))],
  }
}

/** The catalogue's figure stays where VS Data has none, and applying this twice changes nothing. */
export function withVsDataSaves<T extends Member & { companions: Member[] }>(combatant: T, units: VsDataUnits | null | undefined): T {
  if (!units) return combatant
  const savesOf = (sheet: Datasheet) => units.units[sheet.id]?.invulnerableSaves
  return {
    ...withSaves(combatant, savesOf(combatant.selected)),
    companions: combatant.companions.map((member) => withSaves(member, savesOf(member.selected))),
  }
}
