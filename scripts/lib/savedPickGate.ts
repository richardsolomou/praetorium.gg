import { calculateCombat, DEFAULT_COMBAT_OPTIONS } from '../../src/core/combat'
import { noExclusions, resolveCombatRequest, strongestWeaponPreferences } from '../../src/core/combatMatchup'
import { activeCombatRules } from '../../src/core/combatRules'
import { combatAttacks } from '../../src/core/combatScenario'
import { combatUnitTarget } from '../../src/core/combatUnit'
import { battleSizeSelection } from '../../src/core/evaluate'
import type { RosterPick, VsPick } from '../../src/core/roster'
import { readCatalogueComposition } from '../../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../../src/server/catalogueEditions'
import type { rosterFromRow } from '../../src/server/rosterPersistence'
import { unitIdsIn } from '../../src/shared/cataloguePicker'
import { calculateRosterPrice, savedRosterPriceInput } from '../../src/shared/pricing'
import { rosterCombatant } from '../../src/shared/rosterCombatRules'
import { rosterDetachments } from '../../src/shared/rosterDetachments'
import { rosterLoadoutDatasheets, savedPickRead } from '../../src/shared/rosterReads'
import { vsUnitIdOf } from '../../src/shared/vsDataBuild'
import { loadSnapshot } from './catalogueSnapshotLoad'
import { sheetOf, shown } from './savedPickMigration'
import { ids, listErrorsOf, translate, vsDefinitionsIn } from './savedPickTranslation'
import { specialOf } from './vsDataRosters'

/** Every choice left open, for the weapon search to settle, as every screen reads it. */
const searched = { preferences: {}, excluded: noExclusions(), allocation: [] }

type List = ReturnType<typeof rosterFromRow>

/**
 * What the per-pick gate reads of a list in a catalogue directory, for `scripts/migrateSavedPicks.ts` and
 * `scripts/translateBattlePicks.ts` alike: whether VS Data enrols a pick's unit, everything a player sees of a list that a
 * pick's `vs` could move (`readOf`), what the simulator reads of one pick (`simulatorOf`, which `scripts/freezeSavedPicks.ts`
 * keeps), and each pick translated whole (`translations`).
 */
export function savedPickGate(directory: string) {
  const { catalogue, rules } = loadSnapshot(directory)
  const base = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)?.edition.id
  if (!base) throw new Error(`${directory} has no base rules version`)
  const definitionsOf = vsDefinitionsIn(directory)
  const editions = catalogueEditionLoaders(
    directory,
    () => catalogue,
    () => rules,
  )
  const enrolled = (catalogueId: string, pick: RosterPick) => {
    const loaded = editions.catalogueFor(catalogueId)
    return loaded ? vsUnitIdOf(loaded, pick.catalogueId ?? catalogueId, pick.entryId) : undefined
  }
  // The defenders every pick attacks, each with its keywords, which an attacker's rule can ask of it.
  const marines = catalogue.factions.find((faction) => faction.name === 'Imperium - Adeptus Astartes - Space Marines')!.id
  const defenders = ['Intercessor Squad', 'Land Raider'].map((name) => {
    const entryId = unitIdsIn(catalogue, marines).find((id) => catalogue.index.definitions.get(id)?.name === name)!
    const unit = rosterCombatant(catalogue, rules, { catalogueId: marines, detachmentIds: [], picks: [{ entryId }], pickIndex: 0 })!
    const fielded = { sheet: unit.selected, carriers: unit.carriers, models: unit.models }
    const defender = { ...fielded, rules: activeCombatRules(unit.rules, {}) }
    return { name, target: combatUnitTarget(fielded).target!, keywords: unit.selected.keywords, defender }
  })
  /**
   * What the simulator reads of a pick in its list: its defences in each phase, with the rules it holds active as a
   * player starts them, as the matchup takes them; its rules; and its damage against each benchmark. Its `printedTarget`,
   * the profile alone without those rules, is a diagnostic the gate leaves out: a VS pick holds a wargear's invulnerable
   * save as a rule where a catalogue pick also prints it.
   */
  const simulated = async (list: List, pickIndex: number) => {
    const unit = rosterCombatant(editions.catalogueFor(list.catalogueId)!, editions.rulesFor(list.catalogueId), { ...list, pickIndex })
    if (!unit) return null
    const fielded = { sheet: unit.selected, carriers: unit.carriers, models: unit.models }
    const combatant = { ...fielded, rules: activeCombatRules(unit.rules, {}) }
    const damage: Record<string, string> = {}
    for (const { name, target, keywords, defender } of defenders) {
      const preferences = await strongestWeaponPreferences(combatant, defender, searched, {}, async (requests) =>
        requests.map((request) => resolveCombatRequest(request)),
      )
      const attacks = combatAttacks(combatant, { keywords, rules: [] }, preferences, noExclusions())
      for (const phase of ['ranged', 'melee'] as const) {
        const attack = attacks[phase].base
        const options = { ...DEFAULT_COMBAT_OPTIONS, phase }
        damage[`${phase} against ${name}`] = attack ? calculateCombat({ ...attack, target, options }).meanDamage.toFixed(3) : 'none'
      }
    }
    const defences = { ranged: combatUnitTarget(combatant, 'ranged').target, melee: combatUnitTarget(combatant, 'melee').target }
    return {
      simulator: shown({ defences, rules: unit.rules.map((rule) => rule.name), damage }),
      printedTarget: JSON.stringify(shown(combatUnitTarget(fielded).target)),
    }
  }
  /** What the simulator reads of a pick in its list, as the gate compares it. */
  const simulatorOf = async (list: List, pickIndex: number) => (await simulated(list, pickIndex))?.simulator ?? null
  /** A list's rules version, its keys into the frozen ID maps (a retained version's first), and its VS Data Detachments. */
  const vsListOf = (list: Pick<List, 'catalogueId' | 'detachmentIds'>) => {
    const edition = editions.catalogueFor(list.catalogueId)?.edition?.id ?? base
    const retained = list.catalogueId.includes('~')
    const key = (keys: Record<string, string>, id: string) => (retained ? keys[`${edition}~${id}`] : undefined) ?? keys[id]
    return { edition, key, detachments: list.detachmentIds.flatMap((id) => key(ids.detachments, id) ?? []) }
  }
  /** Everything a player sees of a list that a pick's `vs` could move. */
  const readOf = async (list: List) => {
    const loaded = editions.catalogueFor(list.catalogueId)!
    const listRules = editions.rulesFor(list.catalogueId)
    const price = calculateRosterPrice(savedRosterPriceInput(list), loaded, listRules)
    const { key, detachments } = vsListOf(list)
    const picks = []
    for (const index of list.picks.keys()) {
      const unit = price?.units.find((priced) => priced.key === index)
      const { size, toggles, enhancements, upgrades } = unit ?? {}
      // Each Enhancement and upgrade with the VS Data record it is, where one resolves, so `settle` compares it by that
      // record rather than by a name BSData and VS Data spell differently: a VS pick's own, else the one the translation
      // files its catalogue option under (`specialOf`).
      const vsEnhancement = list.picks[index]!.vs?.enhancement
      const filed = vsEnhancement
        ? new Map([[unit?.enhancements[0] ?? unit?.upgrades[0] ?? '', vsEnhancement]])
        : unit
          ? specialOf(unit, detachments, ids, key).filed
          : new Map<string, string>()
      const specials = (names: readonly string[] | undefined) =>
        names?.map((name) => (filed.has(name) ? { name, vsDataId: filed.get(name)! } : { name }))
      const read = await simulated(list, index)
      picks.push({
        points: unit?.points ?? null,
        // A toggle's key is its entry's ID, which a VS pick spells in VS Data's: its name and state are what a player sees.
        legality: shown({
          models: size?.models,
          toggles: toggles?.flatMap((toggle) => (toggle.selected ? [toggle.name] : [])),
          enhancements: specials(enhancements),
          upgrades: specials(upgrades),
        }),
        simulator: read?.simulator ?? null,
        printedTarget: read?.printedTarget ?? null,
        ...sheetOf(rosterLoadoutDatasheets(loaded, savedPickRead(list, index)!, listRules).selected),
      })
    }
    const { points, errors, attachmentErrors, detachmentError, borrowedError, unhandled, builtAsSaved } = price ?? {}
    return {
      list: JSON.stringify(shown({ points, errors, attachmentErrors, detachmentError, borrowedError, unhandled, builtAsSaved })),
      picks,
    }
  }
  /** Each pick translated whole as `scripts/translateSavedPicks.ts` translates it, in its list. */
  const translations = (list: List, at: readonly number[]) => {
    const loaded = editions.catalogueFor(list.catalogueId)!
    const { edition, key, detachments } = vsListOf(list)
    const definitions = definitionsOf(edition)
    const price = calculateRosterPrice(
      { ...savedRosterPriceInput(list), includeUnitLimits: false },
      loaded,
      editions.rulesFor(list.catalogueId),
    )
    const roster = [
      ...[battleSizeSelection(loaded.index, list.limit)].flatMap((selection) => (selection ? [selection] : [])),
      ...rosterDetachments(loaded, list.catalogueId, list.detachmentIds).selections,
    ]
    const listErrors = listErrorsOf(price?.errors ?? [])
    return at.map((index) => {
      const priced = price?.units.find((entry) => entry.key === index)
      if (!definitions || !priced) return { outcome: 'unmatched', reason: 'not priced', vs: undefined }
      return translate({
        base: { edition: base, index: catalogue.index },
        definitions,
        loaded,
        catalogueId: list.catalogueId,
        edition,
        roster,
        faction: key(ids.books, list.catalogueId.slice(list.catalogueId.indexOf('~') + 1)) ?? '',
        detachments,
        battleSize: definitions.all('battle-size').find((size) => size.data.points === list.limit)?.id,
        pick: list.picks[index]!,
        priced,
        loadout: false,
        listErrors,
      })
    })
  }

  /** The list with `vs` given to the picks it names. */
  const withVs = <T extends Pick<List, 'picks'>>(list: T, vs: ReadonlyMap<number, VsPick>): T => ({
    ...list,
    picks: list.picks.map((pick, at) => (vs.has(at) ? { ...pick, vs: vs.get(at)! } : pick)),
  })
  return { base, editions, enrolled, readOf, simulatorOf, translations, withVs }
}
