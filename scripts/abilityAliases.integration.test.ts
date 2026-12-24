import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { RosterPick } from '../src/core/roster'
import { hasTextTokens } from '../src/core/sourceText'
import { datasheetOwner, datasheetSummaries, ruleSummaryFinder } from '../src/server/referenceSummaries'
import { type VsDataSummaries, vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { battleScribeRosterFile } from '../src/shared/battleScribeRoster'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import { completeSteps } from '../src/shared/steps'
import type { VsDataUnits } from '../src/shared/vsData'
import { abilitySummaryIn } from '../src/shared/vsDataAbilities'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { describedReferenceDatasheet, referenceEntriesIn } from './lib/bookDatasheets'
import tournamentLists from './seedPreviewTournamentLists.json' with { type: 'json' }
import { holdsSummaries } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'
/**
 * Whether the snapshot holds BSData's catalogue tree. A frozen alias keys a BSData profile, and a catalogue Upgrade names
 * its record only by a Game Datacards token, so with no tree neither has anything to find.
 */
const treed = fs.existsSync(path.join(directory, 'definitions'))
/** A seed tournament list, as the preview seeds it. */
const seedList = (id: string) =>
  tournamentLists.find((list) => list.id === id) as unknown as {
    name: string
    catalogueId: string
    detachmentIds: string[]
    picks: RosterPick[]
  }

/** A rule only BSData prints finds its VS Data summary however VS Data names it, through the aliases VS Data gives it. */
describe.skipIf(!holdsSummaries(directory))('a VS Data ability by its aliases', () => {
  let summaries: VsDataSummaries
  let units: VsDataUnits
  let catalogue: ReturnType<typeof sharedSnapshot>['catalogue']
  let rules: ReturnType<typeof sharedSnapshot>['rules']

  // This suite runs isolated, so its worker loads the catalogue itself: a load inside a test can exceed the 30s test timeout.
  beforeAll(() => {
    summaries = completeSteps(vsDataSummariesSteps(directory, []))!
    units = summaries.unitsIn(null)
    const snapshot = sharedSnapshot(directory)
    catalogue = snapshot.catalogue
    rules = snapshot.rules
  }, 180_000)

  it('finds a detachment upgrade VS Data names with its "(Upgrade)" suffix', () =>
    expect(abilitySummaryIn(units, '@adepta-sororitas.sacred-champions', 'Writ of Compunction')).not.toBeNull())

  it('finds a detachment rule VS Data keeps under another name and aliases by the name the detachment prints', () =>
    expect(abilitySummaryIn(units, '@imperial-knights.questor-forgepact', 'Mechanicus Allies')).not.toBeNull())

  it('finds an ability VS Data aliases to its BSData profile on a datasheet it has no unit for', () =>
    expect(abilitySummaryIn(units, 'c19c-2ff4-3765-b37f', 'Malus Codicium', '3aa6-2e1e-cf55-6803')).not.toBeNull())

  // A reference sheet keys each ability VS Data links by its record, so the summary an agent or search reads by that id is
  // the page's: for a printed one, the same summary its words find; for one the catalogue prints no text for, the only way
  // to it.
  it('keys reference datasheet abilities by the VS Data records their summaries are', () => {
    const finder = ruleSummaryFinder(summaries)
    // VS Data alone prints no ability's words, so with no catalogue tree every record is the only way to its summary.
    let compared = 0
    for (const faction of catalogue.factions) {
      for (const entryId of referenceEntriesIn(catalogue, faction.id)) {
        const sheet = describedReferenceDatasheet(catalogue, faction.id, entryId, rules)
        if (!sheet) continue
        const keyed = { ...sheet, catalogueId: faction.id }
        const found = datasheetSummaries(finder, keyed).abilities
        sheet.abilities.forEach((ability, at) => {
          if (!ability.vsDataId || ability.kind === 'core') return
          if (!ability.description) {
            expect(found[at], `${sheet.name}: ${ability.name}`).not.toBeNull()
            if (!treed) compared++
            return
          }
          if (!hasTextTokens(ability.description)) return
          const byWords = finder.rule(ability.description, { name: ability.name, id: ability.id, owner: datasheetOwner(keyed) })
          if (!byWords) return
          expect(found[at], `${sheet.name}: ${ability.name}`).toEqual(byWords)
          compared++
        })
        if (compared >= 200) break
      }
      if (compared >= 200) break
    }
    expect(compared).toBeGreaterThanOrEqual(200)
  }, 120_000)

  // A simulator label reads a rule with no name of its own, as one another unit brings or an Enhancement, by the first
  // record its words print, and an army rule a rule grants by name by none, so each copy carries the record it is.
  it.each([
    {
      list: 'preview-top-adepta-sororitas',
      pickIndex: 3,
      rule: 'Purge and Cleanse',
      record: 'adepta-sororitas.immolator.purge-and-cleanse',
    },
    { list: 'preview-top-chaos-daemons', pickIndex: 2, rule: 'Dark Pacts', record: 'chaos-space-marines.dark-pacts' },
    // An Enhancement or Upgrade is its Detachment's record, on a VS pick and a catalogue pick, however VS Data spells it.
    {
      list: 'preview-top-adepta-sororitas',
      pickIndex: 2,
      rule: 'Through Suffering, Strength',
      record: 'adepta-sororitas.hallowed-martyrs.through-suffering-strength',
    },
    {
      list: 'preview-top-chaos-knights',
      // The seed bears it on a catalogue pick, which builds only from the tree, so without one a VS pick of the same War
      // Dog Brigand bears it.
      ...(treed ? { pickIndex: 0 } : { pickIndex: 3, enhancement: 'chaos-knights.houndpack-lance.final-howl-aura' }),
      rule: 'Final Howl (Aura)',
      record: 'chaos-knights.houndpack-lance.final-howl-aura',
    },
    {
      list: 'preview-top-ultramarines',
      pickIndex: 1,
      // A VS pick's combat rule takes VS Data's name.
      rule: 'Furious Assault (Upgrade)',
      record: 'space-marines.assault-brethren.furious-assault-upgrade',
    },
    {
      list: 'preview-top-imperial-knights',
      pickIndex: 2,
      rule: 'Bearer of the Judicant’s Helm',
      record: 'imperial-knights.valourstrike-lance.bearer-of-the-judicants-helm',
    },
  ] as { list: string; pickIndex: number; enhancement?: string; rule: string; record: string }[])(
    'carries $rule’s record on its combat rule copy',
    ({ list, pickIndex, enhancement, rule, record }) => {
      const seeded = seedList(list)
      const picks = seeded.picks.map((pick, at) =>
        at === pickIndex && enhancement && pick.vs ? { ...pick, vs: { ...pick.vs, enhancement } } : pick,
      )
      const combatant = rosterCombatant(catalogue, rules, { ...seeded, picks, pickIndex })!
      expect(combatant.rules.find((each) => each.name === rule)?.summaryVsDataId).toBe(record)
    },
  )

  it('names a granted army rule’s record in the Tabletop export', () => {
    const list = seedList('preview-top-chaos-daemons')
    const priced = { points: 0, units: list.picks.map((_, key) => ({ key, points: 0 })) }
    const { descriptions } = battleScribeRosterFile({ ...list, units: list.picks }, catalogue, rules, priced)
    const pacts = descriptions.filter((description) => description.name === 'Dark Pacts')
    expect(pacts.length).toBeGreaterThan(0)
    expect(pacts.every((description) => description.vsDataId === 'chaos-space-marines.dark-pacts')).toBe(true)
  })

  // Titanicus Traitoris's Reaver Titan shares the Imperial Reaver Titan's profile, whose VS Data record is the Imperial
  // unit's: the sheet keys it by its own Chaos Reaver Titan's record, the one its words find.
  it('keys a shared profile on a chaos Titan by its own unit’s record', () => {
    const finder = ruleSummaryFinder(summaries)
    const book = '880c-c7e-4a43-a0c1'
    const sheet = describedReferenceDatasheet(catalogue, book, 'f1e5-9e28-9096-27be', rules)!
    const keyed = { ...sheet, catalogueId: book }
    const at = sheet.abilities.findIndex((ability) => ability.name === 'Striding Colossus')
    const ability = sheet.abilities[at]!
    expect(ability.vsDataId).toBe('chaos-titan-legions.chaos-reaver-titan.striding-colossus')
    const byWords = finder.rule(ability.description, { name: ability.name, id: ability.id, owner: datasheetOwner(keyed) })
    expect(byWords).not.toBeNull()
    expect(datasheetSummaries(finder, keyed).abilities[at]).toEqual(byWords)
  })
})
