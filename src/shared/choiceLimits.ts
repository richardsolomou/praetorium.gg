import { activatedMenuOptions, combatChoiceOption } from '../core/combatRules'
import { sameChoiceOption } from '../core/choiceOption'
import { uniqueBy } from '../core/collections'
import type { FrozenChoiceLimit } from '../core/armyChoiceLimits'
import type { Roster } from '../core/battle'
import { fieldedPicks } from '../core/printedDefaults'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import { CHOICE_LIMIT_ENTRIES_MAX, CHOICE_LIMITS_MAX, choiceLimitSchema } from '../core/commands'
import { matchesKeywordSelector } from '../core/keywords'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { type ChoiceRule, choiceRuleKey, choiceTextKey as key, sameChoiceRule } from '../core/choiceRule'
import type { TextFacts } from '../core/textFacts'
import { heldRecordsOf } from './abilityCpGains'
import { vsDetachmentRules } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsArmyRules, vsDetachmentRecord } from './detachmentRecords'
import { boughtDetachmentIds } from './rosterDetachments'
import { vsPickKeywordsFor } from './vsDataBuild'
import { vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'

type Held = { name: string; facts: TextFacts | undefined }

const named = (name: string) => name.slice(0, ROSTER_NAME_MAX_LENGTH).trim()

function listRules(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
): (Held & { ruleRecord: string })[] {
  const army = vsArmyRules(loaded, list.catalogueId).map(({ id, name }) => ({
    name,
    ruleRecord: `ability:${id}`,
    facts: vsRecordFactsOf(loaded, `ability:${id}`),
  }))
  const detachments = boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds).flatMap(
    (id) => vsDetachmentRules(loaded, list.catalogueId, id) ?? [],
  )
  return [...army, ...detachments.map(({ id, name, facts }) => ({ name, ruleRecord: `ability:${id}`, facts }))].filter(({ name }) =>
    named(name),
  )
}

const listStratagems = (loaded: LoadedCatalogue, list: { catalogueId: string; detachmentIds: readonly string[] }): Held[] =>
  boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds).flatMap((id) =>
    (vsDetachmentRecord(loaded, null, id)?.stratagems ?? []).map(({ id: stratagem, name }) => ({
      name,
      facts: vsRecordFactsOf(loaded, `ability:${currentStratagemId(stratagem)}`),
    })),
  )

/**
 * The shown reading's where there is one, as Harbingers of Dread's compiled reading names only the
 * two of its seven options that change a roll.
 */
const optionsOf = (facts: TextFacts | undefined) =>
  uniqueBy(
    (facts?.combat?.leaves ?? [])
      .flatMap((leaf) => (leaf.shown ?? leaf.compiled)?.choices ?? [])
      .flatMap((choice) => (choice.option ? [combatChoiceOption(choice)] : [])),
    (option) => option.optionId ?? key(option.label),
  )

/**
 * Only where the rule's default choice activates them for the whole army, not for some units or
 * ones a player selects, as Paragons of Terror does every Harbingers of Dread option.
 */
function alwaysActivated(facts: TextFacts | undefined, target: ChoiceRule) {
  return (facts?.combat?.leaves ?? []).flatMap((leaf) => {
    const compiled = leaf.compiled
    const choice = compiled?.choices[compiled.defaultChoice - 1]
    return choice && !choice.units && !choice.selected ? activatedMenuOptions(choice.effects, undefined, target) : []
  })
}

/**
 * The battle's pick authority reads what this freezes (`choiceChangeBlocks`): anything a sender put
 * there is dropped, and a unit's own pick of an army rule's options is left to its unit;
 * `recordsOf` is as `withFrozenCpGains` takes it.
 */
export function withFrozenChoiceLimits<T extends Roster>(roster: T, loaded: LoadedCatalogue, recordsOf = heldRecordsOf): T {
  const built = roster.built
  if (!built) return roster
  const { choiceLimits: _sent, ...kept } = built
  const unfrozen = { ...roster, built: kept }
  try {
    const picks = fieldedPicks(built) ?? []
    const current = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
    const list = { catalogueId: current.catalogueId, detachmentIds: current.detachmentIds, picks: current.picks ?? [] }
    const rules = listRules(loaded, list)
    const { held, placed } = recordsOf(loaded, list)
    // Each record a unit holds once, however many units hold it: two Captains give Codex
    // Discipline's extra use once.
    const seen = new Set<string>()
    const unitRecords: Held[] = []
    for (const records of held.values())
      for (const { record, name } of records) {
        if (seen.has(record)) continue
        seen.add(record)
        unitRecords.push({ name, facts: vsRecordFactsOf(loaded, record as VsRuleKey) })
      }
    // The fielded units carry no VS build, so keywords are read from the builds the list's picks
    // place, as pricing reads them.
    const placedUnits = placed.map((unit) => ({ entryId: list.picks[unit.pickIndex]?.entryId ?? '', vs: unit.vs }))
    // A faction-only army leaves its units unknown, so its extra uses and every `whileArmyHas`
    // can't be told, and freezing none beats limits a battle could outgrow.
    if (!placedUnits.length) return unfrozen
    const keywordsAt = vsPickKeywordsFor(
      loaded,
      { catalogueId: list.catalogueId, detachmentIds: list.detachmentIds, limit: 0 },
      placedUnits,
    )
    const armyHas = (selectors: readonly string[]) =>
      placedUnits.some((_, at) => {
        const keywords = keywordsAt(at)
        return !keywords || selectors.some((selector) => matchesKeywordSelector(selector, keywords))
      })
    const givers = [...rules, ...unitRecords]
    const stratagems = listStratagems(loaded, list)
    const limits: FrozenChoiceLimit[] = []
    const seenRules = new Set<string>()
    for (const target of rules) {
      const rule = named(target.name)
      const identity = { rule, ruleRecord: target.ruleRecord }
      const targetKey = choiceRuleKey(identity)
      if (seenRules.has(targetKey)) continue
      seenRules.add(targetKey)
      const aimed = <E extends ChoiceRule>(entries: readonly E[] | undefined) =>
        (entries ?? []).filter((entry) => sameChoiceRule(entry, identity))
      const override = givers.flatMap(({ name, facts }) =>
        aimed(facts?.choiceOverrides).map((entry) => ({ source: named(name), ...entry })),
      )[0]
      const selection = override?.selection ?? target.facts?.choiceSelection
      const extraUses = givers.flatMap(({ name, facts }) =>
        aimed(facts?.choiceExtraUses).flatMap(({ options, count, whileArmyHas }) =>
          whileArmyHas?.length && !armyHas(whileArmyHas) ? [] : [{ source: named(name), ...(options ? { options } : {}), count }],
        ),
      )
      // An army pick another rule adds beside the rule's own, as Skulls for the Skull Throne; a
      // Stratagem of a Detachment the list didn't buy adds none.
      const addedBy = [...givers, ...stratagems].flatMap(({ name, facts }) =>
        named(name) && aimed(facts?.choicePicks).some((pick) => pick.to === 'army' && pick.with === 'adds') ? [named(name)] : [],
      )
      const restrictions = givers.flatMap(({ name, facts }) =>
        aimed(facts?.choiceRestrictions).map(({ only, units }) => ({ source: named(name), only, units })),
      )
      const options = optionsOf(target.facts)
      const allActive =
        options.length > 1
          ? rules.find(({ facts }) => {
              if (facts === target.facts) return false
              const typed = facts?.choicePicks?.filter((pick) => pick.ruleRecord)
              if (typed?.length && !aimed(typed).some((pick) => pick.all && pick.to === 'army' && pick.with !== 'adds')) return false
              const activated = alwaysActivated(facts, identity)
              return options.every((option) => activated.some((wanted) => sameChoiceOption(option, wanted)))
            })
          : undefined
      if (!selection && !extraUses.length && !restrictions.length && !allActive) continue
      const limit = choiceLimitSchema.safeParse({
        ...identity,
        ...(selection ? { selection } : {}),
        ...(override ? { selectionFrom: override.source } : {}),
        ...(extraUses.length ? { extraUses: extraUses.slice(0, CHOICE_LIMIT_ENTRIES_MAX) } : {}),
        ...(restrictions.length ? { restrictions: restrictions.slice(0, CHOICE_LIMIT_ENTRIES_MAX) } : {}),
        ...(allActive ? { allActive: named(allActive.name) } : {}),
        ...(addedBy.length ? { addedBy: [...new Set(addedBy)].slice(0, CHOICE_LIMIT_ENTRIES_MAX) } : {}),
      })
      // A limit the battle's schema refuses would drop every limit of the list (`.catch`), so it
      // alone is left out.
      if (limit.success) limits.push(limit.data)
      else console.error({ event: 'choice_limit_freeze_failed', catalogueId: built.catalogueId, rule, error: limit.error.message })
    }
    return limits.length ? { ...roster, built: { ...kept, choiceLimits: limits.slice(0, CHOICE_LIMITS_MAX) } } : unfrozen
  } catch (error) {
    console.error({ event: 'choice_limit_freeze_failed', catalogueId: built.catalogueId, error })
    return unfrozen
  }
}
