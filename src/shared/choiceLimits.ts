import type { FrozenChoiceLimit } from '../core/armyChoiceLimits'
import { fieldedPicks, type Roster } from '../core/battle'
import type { ChoiceSelection } from '../core/battleChoices'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import { CHOICE_LIMIT_ENTRIES_MAX, CHOICE_LIMITS_MAX, choiceLimitSchema } from '../core/commands'
import { matchesKeywordSelector } from '../core/keywords'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { foldedText } from '../core/text'
import type { TextFacts } from '../core/textFacts'
import { heldRecordsOf } from './abilityCpGains'
import { vsDetachmentRules } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsArmyRules, vsDetachmentRecord } from './detachmentRecords'
import { boughtDetachmentIds } from './rosterDetachments'
import { vsPickKeywordsFor } from './vsDataBuild'
import { vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'

type Held = { name: string; facts: TextFacts | undefined }

const key = (name: string) => foldedText(name).replaceAll(/\s+/g, ' ').trim()
const named = (name: string) => name.slice(0, ROSTER_NAME_MAX_LENGTH).trim()

/** The army rules of a list's book, then the rules of the Detachments it buys, by name with what VS Data records of each. */
function listRules(loaded: LoadedCatalogue, list: { catalogueId: string; detachmentIds: readonly string[] }): Held[] {
  const army = vsArmyRules(loaded, list.catalogueId).map(({ id, name }) => ({ name, facts: vsRecordFactsOf(loaded, `ability:${id}`) }))
  const detachments = boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds).flatMap(
    (id) => vsDetachmentRules(loaded, list.catalogueId, id) ?? [],
  )
  return [...army, ...detachments.map(({ name, facts }) => ({ name, facts }))].filter((rule) => named(rule.name))
}

/** The Stratagems of the Detachments a list buys, by name with what VS Data records of each. */
const listStratagems = (loaded: LoadedCatalogue, list: { catalogueId: string; detachmentIds: readonly string[] }): Held[] =>
  boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds).flatMap((id) =>
    (vsDetachmentRecord(loaded, null, id)?.stratagems ?? []).map(({ id: stratagem, name }) => ({
      name,
      facts: vsRecordFactsOf(loaded, `ability:${currentStratagemId(stratagem)}`),
    })),
  )

/**
 * The options a rule's words name, as its choices print them on a datasheet: its shown reading where it has one, as
 * Harbingers of Dread's compiled reading names only the two of its seven options that change a roll.
 */
const optionsOf = (facts: TextFacts | undefined) =>
  new Set(
    (facts?.combat?.leaves ?? [])
      .flatMap((leaf) => (leaf.shown ?? leaf.compiled)?.choices ?? [])
      .flatMap((choice) => (choice.option ? [key(choice.option)] : [])),
  )

/**
 * The options of other rules a rule makes active for the whole army at all times: those its default choice activates
 * where that choice is for no units of its own, nor only the units a player selects, as Paragons of Terror activates
 * every Harbingers of Dread option.
 */
function alwaysActivated(facts: TextFacts | undefined) {
  return (facts?.combat?.leaves ?? []).flatMap((leaf) => {
    const compiled = leaf.compiled
    const choice = compiled?.choices[compiled.defaultChoice - 1]
    return choice && !choice.units && !choice.selected ? choice.effects.flatMap((effect) => effect.activates ?? []).map(key) : []
  })
}

/**
 * A selection as fielding freezes it. A pick made of parts keeps each part's own pick and how long it holds, and around
 * them the whole in the terms the pick authority, and a bundle from before parts that strips them, reads: `choose` the
 * picks of every part at one moment, no roll of its own, since a roll of the whole would count a chosen part and a rolled
 * one as two moments, and holding the battle while any part does, since a part that holds until completed would wait on
 * one that never is. So no reader blocks a legal pick; each part's own limits wait on a reader of parts.
 */
const frozenSelection = ({ parts, ...selection }: ChoiceSelection) => {
  if (!parts) return selection
  const { roll, ...whole } = selection
  const lasts = (part: (typeof parts)[number]) => part.lasts ?? selection.lasts
  return {
    ...whole,
    choose: selection.choose * parts.length,
    lasts: parts.some((part) => lasts(part) === 'battle') ? ('battle' as const) : selection.lasts,
    parts: parts.map((part) => ({
      name: part.name,
      options: part.options,
      choose: selection.choose,
      ...(roll ? { roll } : {}),
      lasts: lasts(part),
    })),
  }
}

/**
 * A fielded list with how its army picks its rules' options frozen into it (`choiceLimits`), which the battle's pick
 * authority reads (`choiceChangeBlocks`): each army or Detachment rule's selection, or the one another of the list's rules
 * puts in its place; the extra uses of spent options its rules and units bring, each kept only while the army has a unit
 * its `whileArmyHas` names (or one whose keywords can't be read); the options some units are held to; the rule that keeps
 * every option active; and the rules and bought Stratagems that add an army pick of it. Whatever a sender put there is
 * dropped, and a rules version that records none, or a list that places no units, freezes none. A unit's own pick of an
 * army rule's options is left to its unit.
 */
export function withFrozenChoiceLimits<T extends Roster>(roster: T, loaded: LoadedCatalogue): T {
  const built = roster.built
  if (!built) return roster
  const { choiceLimits: _sent, ...kept } = built
  const unfrozen = { ...roster, built: kept }
  try {
    const picks = fieldedPicks(built) ?? []
    const current = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
    const list = { catalogueId: current.catalogueId, detachmentIds: current.detachmentIds, picks: current.picks ?? [] }
    const rules = listRules(loaded, list)
    const { held, placed } = heldRecordsOf(loaded, list)
    // Each record a unit holds once, however many units hold it: two Captains give Codex Discipline's extra use once.
    const seen = new Set<string>()
    const unitRecords: Held[] = []
    for (const records of held.values())
      for (const { record, name } of records) {
        if (seen.has(record)) continue
        seen.add(record)
        unitRecords.push({ name, facts: vsRecordFactsOf(loaded, record as VsRuleKey) })
      }
    // The fielded units carry no VS build, so keywords are read from the builds the list's picks place, as pricing reads them.
    const placedUnits = placed.map((unit) => ({ entryId: list.picks[unit.pickIndex]?.entryId ?? '', vs: unit.vs }))
    // A list that places no units, as a faction-only army, leaves its units unknown: the extra uses they would bring and
    // every `whileArmyHas` can't be told, so it freezes none rather than limits a battle could outgrow.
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
      if (seenRules.has(key(rule))) continue
      seenRules.add(key(rule))
      const aimed = <E extends { rule: string }>(entries: readonly E[] | undefined) =>
        (entries ?? []).filter((entry) => key(entry.rule) === key(rule))
      const override = givers.flatMap(({ name, facts }) =>
        aimed(facts?.choiceOverrides).map((entry) => ({ source: named(name), ...entry })),
      )[0]
      const selection = override?.selection ?? target.facts?.choiceSelection
      const extraUses = givers.flatMap(({ name, facts }) =>
        aimed(facts?.choiceExtraUses).flatMap(({ options, count, whileArmyHas }) =>
          whileArmyHas?.length && !armyHas(whileArmyHas) ? [] : [{ source: named(name), ...(options ? { options } : {}), count }],
        ),
      )
      // An army pick another rule adds beside the rule's own, as Skulls for the Skull Throne; a Stratagem of a Detachment
      // the list didn't buy adds none.
      const addedBy = [...givers, ...stratagems].flatMap(({ name, facts }) =>
        named(name) && aimed(facts?.choicePicks).some((pick) => pick.to === 'army' && pick.with === 'adds') ? [named(name)] : [],
      )
      const restrictions = givers.flatMap(({ name, facts }) =>
        aimed(facts?.choiceRestrictions).map(({ only, units }) => ({ source: named(name), only, units })),
      )
      const options = optionsOf(target.facts)
      const allActive =
        options.size > 1
          ? rules.find(({ facts }) => {
              if (facts === target.facts) return false
              const activated = new Set(alwaysActivated(facts))
              return [...options].every((option) => activated.has(option))
            })
          : undefined
      if (!selection && !extraUses.length && !restrictions.length && !allActive) continue
      const limit = choiceLimitSchema.safeParse({
        rule,
        ...(selection ? { selection: frozenSelection(selection) } : {}),
        ...(override ? { selectionFrom: override.source } : {}),
        ...(extraUses.length ? { extraUses: extraUses.slice(0, CHOICE_LIMIT_ENTRIES_MAX) } : {}),
        ...(restrictions.length ? { restrictions: restrictions.slice(0, CHOICE_LIMIT_ENTRIES_MAX) } : {}),
        ...(allActive ? { allActive: named(allActive.name) } : {}),
        ...(addedBy.length ? { addedBy: [...new Set(addedBy)].slice(0, CHOICE_LIMIT_ENTRIES_MAX) } : {}),
      })
      // A limit the battle's schema refuses would drop every limit of the list (`.catch`), so it alone is left out.
      if (limit.success) limits.push(limit.data)
      else console.error({ event: 'choice_limit_freeze_failed', catalogueId: built.catalogueId, rule, error: limit.error.message })
    }
    return limits.length ? { ...roster, built: { ...kept, choiceLimits: limits.slice(0, CHOICE_LIMITS_MAX) } } : unfrozen
  } catch (error) {
    console.error({ event: 'choice_limit_freeze_failed', catalogueId: built.catalogueId, error })
    return unfrozen
  }
}
