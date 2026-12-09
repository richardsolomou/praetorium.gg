import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { datasheetIn } from '../src/shared/catalogue'
import { completeSteps } from '../src/shared/steps'
import type { VsDataUnits } from '../src/shared/vsData'
import { abilitySummaryIn, datasheetAbilitySummary } from '../src/shared/vsDataAbilities'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

/** A rule only BSData prints finds its VS Data summary however VS Data names it, through the aliases VS Data gives it. */
describe.skipIf(!fs.existsSync(directory))('a VS Data ability by its aliases', () => {
  let units: VsDataUnits
  let catalogue: ReturnType<typeof sharedSnapshot>['catalogue']

  // This suite runs isolated, so its worker loads the catalogue itself: a load inside a test can exceed the 30s test timeout.
  beforeAll(() => {
    units = completeSteps(vsDataSummariesSteps(directory, []))!.unitsIn(null)
    catalogue = sharedSnapshot(directory).catalogue
  }, 180_000)

  it('finds a detachment upgrade VS Data names with its "(Upgrade)" suffix', () =>
    expect(abilitySummaryIn(units, '@adepta-sororitas.sacred-champions', 'Writ of Compunction')).not.toBeNull())

  it('finds a detachment rule VS Data keeps under another name and aliases by the name the detachment prints', () =>
    expect(abilitySummaryIn(units, '@imperial-knights.questor-forgepact', 'Mechanicus Allies')).not.toBeNull())

  it('finds an ability VS Data aliases to its BSData profile on a datasheet it has no unit for', () =>
    expect(abilitySummaryIn(units, 'c19c-2ff4-3765-b37f', 'Malus Codicium', '3aa6-2e1e-cf55-6803')).not.toBeNull())

  it('finds The Silent King’s Relentless March by the profile its datasheet prints, through our frozen alias', () => {
    const silentKing = datasheetIn(catalogue, 'b654-a18a-ea1-3bf2', '9bf2-9132-e24a-20cb')!
    // BSData prints it as a "Triarch Abilities" profile, which the sheet keeps among its profiles rather than its abilities.
    const relentlessMarch = silentKing.profiles.find((profile) => profile.name === 'Relentless March (Aura)')!
    const summary = units.abilities['necrons.the-silent-king.relentless-march-aura']
    expect(relentlessMarch).toBeDefined()
    expect(summary).toBeDefined()
    expect(abilitySummaryIn(units, silentKing.id, relentlessMarch.name, relentlessMarch.id)).toBe(summary)
    expect(datasheetAbilitySummary(units, silentKing.id, relentlessMarch.id, [], relentlessMarch.name)).toBe(summary)
  })

  // Each is a profile of its own type under one of the unit's abilities, which VS Data aliases only by Game Datacards' id,
  // and whose name, read without its "(Aura, Psychic)", names no record of the unit's: Angron's even reads "Overwhelmlng".
  it.each([
    {
      unit: 'Angron',
      book: 'df9a-59b2-f464-59ad',
      entry: '37e4-799e-798f-19a8',
      name: 'Overwhelming Wrath (Aura)',
      record: 'world-eaters.angron.overwhelmlng-wrath-aura',
    },
    {
      unit: 'Be’lakor',
      book: 'd265-877b-e03d-30ca',
      entry: 'dbc7-8a96-dbbc-7e29',
      name: 'Wreathed in Shadows (Aura, Psychic)',
      record: 'chaos-daemons.belakor.wreathed-in-shadows-aura-psychic',
    },
    {
      unit: 'Be’lakor',
      book: 'd265-877b-e03d-30ca',
      entry: 'dbc7-8a96-dbbc-7e29',
      name: 'Pall of Despair (Aura, Psychic)',
      record: 'chaos-daemons.belakor.pall-of-despair-aura-psychic',
    },
    {
      unit: 'Magnus the Red',
      book: '1069-10ff-3ba9-873b',
      entry: '87e5-234f-587c-b917',
      name: 'Time Flux (Aura, Psychic)',
      record: 'thousand-sons.magnus-the-red.time-flux-aura-psychic',
    },
  ])('finds $unit’s $name by the profile its datasheet prints, through our frozen alias', ({ book, entry, name, record }) => {
    const sheet = datasheetIn(catalogue, book, entry)!
    const profile = sheet.profiles.find((held) => held.name === name)!
    const summary = units.abilities[record]
    expect(profile).toBeDefined()
    expect(summary).toBeDefined()
    expect(abilitySummaryIn(units, sheet.id, profile.name, profile.id)).toEqual(summary)
    expect(datasheetAbilitySummary(units, sheet.id, profile.id, [], profile.name)).toEqual(summary)
  })
})
