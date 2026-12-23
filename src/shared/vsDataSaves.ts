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
import type { VsDataInvulnerableSave, VsDataUnits } from './vsData'
import { plainQuotes } from '../core/text'

type Member = { selected: Datasheet; rules: CombatRule[] }

const VS_DATA_SAVE = 'vs-data-invulnerable:'
const isInvulnerable = (name: string) => datasheetCharacteristicKind(name) === 'invulnerable-save'
// VS Data writes a typographic apostrophe where the catalogue may write a straight one, as in Aun’va.
const sameModel = (left: string, right: string) => plainQuotes(left) === plainQuotes(right)

/** A summary's words alone, as a label: VS Data's own wording, never a source's. */
export const summaryWords = (summary: RuleSummary) =>
  ruleSummaryBlocks(summary)
    .flatMap((block) => ('paragraph' in block ? [block.paragraph] : block.items))
    .map((runs) => runs.map((run) => run.text).join(''))
    .join(' ')

/**
 * The rule a save that holds only against some attacks, or only under a condition, is in combat; one `model` alone holds
 * protects that model's carriers alone, so a Trooper's save against ranged attacks leaves its Sergeant to their own.
 * `qualifier` tells it apart from another save of its roll, as the simulator chooses and applies rules by name.
 */
function saveRule(sheet: Datasheet, save: VsDataInvulnerableSave, id: string, model?: string, qualifier?: string): CombatRule {
  const phases = save.against ? [save.against] : (['ranged', 'melee'] as const)
  const scope = save.against ? `Against ${save.against} attacks` : 'Against every attack'
  const label = save.conditional && save.summary ? summaryWords(save.summary) : scope
  const choices: CombatRuleChoice[] = [
    { label, effects: [{ role: 'defender', phases: [...phases], invulnerable: save.roll, ...(model ? { modelKeywords: [model] } : {}) }] },
  ]
  // A selection counts from 1, 0 leaving the rule off, as a conditional save is until a player turns it on.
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
 * Whether `profile` is a stat line whose save a custom unit sets (`Datasheet.customSaves`), which keeps it as printed:
 * under its own `vs:` ID, an attached member's (`attachedProfilePrefix`), or one its bearers print (`vsBearerLineId`).
 */
export const hasCustomSave = (sheet: Pick<Datasheet, 'customSaves'>, profile: { id: string }) => {
  const line = profile.id.replace(/^attached:\d+:/, '').split('|')[0]
  return Boolean(sheet.customSaves?.some((each) => line === `vs:${each}`))
}

/** VS Data's typed saves for a sheet, but those of the stat lines whose save a custom unit sets. */
export const typedSavesBeside = (sheet: Pick<Datasheet, 'customSaves'>, saves: readonly VsDataInvulnerableSave[] | undefined) =>
  sheet.customSaves?.length ? saves?.filter((save) => !sheet.customSaves!.includes(save.profile)) : saves

/** A member with `saves`, VS Data's typed invulnerable saves for its sheet, read as `withVsDataSaves` reads a served unit's. */
export function withSaves<T extends Member>(member: T, served: readonly VsDataInvulnerableSave[] | undefined): T {
  if (member.rules.some((rule) => rule.id.startsWith(VS_DATA_SAVE))) return member
  const saves = typedSavesBeside(member.selected, served)
  // A save a custom unit sets stands for the catalogue's written one, as VS Data's typed saves do.
  if (!saves?.length)
    return member.selected.customSaves?.length
      ? { ...member, rules: member.rules.filter((rule) => !isWrittenInvulnerableSave(rule.name)) }
      : member
  const always = saves.filter((save) => !save.against && !save.conditional)
  const unitProfiles = member.selected.profiles.filter((profile) => datasheetProfileKind(profile.type) === 'unit')
  // A model's own save is on its profile, so Ibram Gaunt's protects his wounds and not his Ghosts'.
  const savedBy = (name: string) =>
    always.find((save) => save.model && sameModel(save.model, name)) ??
    (unitProfiles.length === 1 ? always[0] : always.find((save) => !save.model))
  // A model VS Data names otherwise than the datasheet, as its Kill Team Terminator is Garran Branatar, keeps the catalogue's figure.
  const renamed = always.some(({ model }) => model && !unitProfiles.some((profile) => sameModel(profile.name, model)))
  const selected: Datasheet = {
    ...member.selected,
    profiles: member.selected.profiles.map((profile) => {
      if (datasheetProfileKind(profile.type) !== 'unit' || hasCustomSave(member.selected, profile)) return profile
      const save = savedBy(profile.name)
      if (!save && renamed) return profile
      // A save the roster grants, as an enhancement does, stays as the catalogue projects it.
      const projected = profile.values.find((value) => isInvulnerable(value.name) && value.modifiers?.length)
      if (projected) return profile
      const values = profile.values.filter((value) => !isInvulnerable(value.name))
      return { ...profile, values: save ? withInvulnerableColumn(values, { name: 'InSv', value: `${save.roll}+` }) : values }
    }),
  }
  const ruled = saves.filter((save) => save.against || save.conditional)
  // A condition by its words, else by its record, else by the profile printing it, so two conditions are alike only where
  // they read alike.
  const conditionOf = (save: VsDataInvulnerableSave) =>
    save.conditional ? (save.summary ? summaryWords(save.summary) : (save.condition ?? save.profile)) : ''
  const alike = (left: VsDataInvulnerableSave, right: VsDataInvulnerableSave) =>
    left.roll === right.roll && left.against === right.against && conditionOf(left) === conditionOf(right)
  // A save some of the unit's profiles hold and others don't is its model's alone; one every profile holds alike, as each
  // Howling Banshee's against melee attacks, reaches the whole unit as it did.
  const heldAlone = (save: VsDataInvulnerableSave) =>
    unitProfiles.length > 1 &&
    !unitProfiles.every((profile) => ruled.some((other) => alike(other, save) && (!other.model || sameModel(other.model, profile.name))))
  // A save the unit's lines each print alike is one rule, however many lines print it.
  const placed = uniqueBy(
    ruled.map((save) => ({ save, model: save.model && heldAlone(save) ? save.model : undefined })),
    ({ save, model }) => JSON.stringify([model ?? null, save.roll, save.against ?? null, conditionOf(save)]),
  )
  // Saves of one roll that differ, by whom or what they protect against, are named apart; alike ones stay one rule.
  const qualifierOf = ({ save, model }: (typeof placed)[number]) => {
    const differs = placed.some((other) => other.save.roll === save.roll && (other.model !== model || !alike(other.save, save)))
    if (!differs) return undefined
    // Conditions that differ where all else is alike are counted, the same condition taking the same count.
    const conditions = [
      ...new Set(
        placed
          .filter((other) => other.save.roll === save.roll && other.model === model && other.save.against === save.against)
          .map((other) => conditionOf(other.save)),
      ),
    ]
    const counted = save.conditional && conditions.length > 1 && String(conditions.indexOf(conditionOf(save)) + 1)
    return [model, save.against, save.conditional && 'conditional', counted].filter(Boolean).join(', ')
  }
  // Each rule by its profile and attacks, counted where several share both, so a player turns each on alone.
  const idOf = ({ save }: (typeof placed)[number]) => `${VS_DATA_SAVE}${save.profile}:${save.against ?? ''}`
  const ids = placed.map((entry, at) => {
    const sharing = placed.flatMap((other, index) => (idOf(other) === idOf(entry) ? [index] : []))
    return sharing.length > 1 ? `${idOf(entry)}:${sharing.indexOf(at) + 1}` : idOf(entry)
  })
  return {
    ...member,
    selected,
    // VS Data's typed saves stand for the catalogue's written ones, so a save is not counted twice.
    rules: [
      ...member.rules.filter((rule) => !isWrittenInvulnerableSave(rule.name)),
      ...placed.map((entry, at) => saveRule(member.selected, entry.save, ids[at]!, entry.model, qualifierOf(entry))),
    ],
  }
}

/**
 * A combatant whose invulnerable saves are VS Data's typed ones wherever VS Data has the unit's: a model's own on its
 * profile, one against only ranged or melee attacks as a rule for that phase, and a conditional one as an option off
 * until a player turns it on. The catalogue's figure stays where VS Data has none. Applying it twice changes nothing.
 */
export function withVsDataSaves<T extends Member & { companions: Member[] }>(combatant: T, units: VsDataUnits | null | undefined): T {
  if (!units) return combatant
  const savesOf = (sheet: Datasheet) => units.units[sheet.id]?.invulnerableSaves
  return {
    ...withSaves(combatant, savesOf(combatant.selected)),
    companions: combatant.companions.map((member) => withSaves(member, savesOf(member.selected))),
  }
}
