import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { buildPick } from '../src/shared/vsDataBuild'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

/** Wargear limits the unit cards print, as VS Data caps a choice per so many models. */
describe.skipIf(!holdsVsData(directory))('wargear limits the cards print', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const firstOf = (book: string, unit: string) => {
    const list = { catalogueId: bookNamed(loaded, book), detachmentIds: [] }
    return { list, first: firstPick(loaded, list, unitNamed(loaded, list.catalogueId, unit)) }
  }

  /** The errors a unit of `models` breaks with `count` of its `model` taking one option, by their message. */
  const errorsHolding = (book: string, unit: string, model: string, models: number, option: string, count: number) => {
    const { list, first } = firstOf(book, unit)
    const sized = { ...first, vs: { ...first.vs!, models: { ...first.vs!.models, [model]: models } } }
    const choice = buildPick(loaded, sized, list, {})!.choices.find((candidate) => candidate.options.some((held) => held.name === option))!
    const optionId = choice.options.find((held) => held.name === option)!.id
    const pick = { ...sized, vs: { ...sized.vs!, options: { [choice.key]: { [optionId]: count } } } }
    const price = calculateRosterPrice({ ...list, disposition: null, limit: 3000, units: [pick] }, loaded, rules)
    // The list's own errors, as having no Detachment, are not the unit's.
    return price!.errors.filter((error) => error.entryId === pick.entryId).map((error) => error.message)
  }

  const nobz = ['Xenos - Orks', 'Nobz', 'orks.nobz.nob', 'Big Choppa'] as const
  const scions = ['Imperium - Astra Militarum', 'Tempestus Scions', 'astra-militarum.tempestus-scions.tempestus-scion', 'Flamer'] as const

  // Tempestus Scions field a Tempestor beside the Scions, so five of them are four Scions.
  it.each([
    ['Nobz', nobz, 5],
    ['Tempestus Scions', scions, 4],
  ] as const)('lets five %s take one of each special weapon, not two', (_, [book, unit, model, option], models) =>
    expect(errorsHolding(book, unit, model, models, option, 2)).toEqual([`takes at most 1 ${option}, has 2`]),
  )

  it.each([
    ['Nobz', nobz, 10],
    ['Tempestus Scions', scions, 9],
  ] as const)('lets ten %s take two of a special weapon', (_, [book, unit, model, option], models) =>
    expect(errorsHolding(book, unit, model, models, option, 2)).toEqual([]),
  )

  it('lets ten Neophyte Hybrids take one webber, not two', () => {
    const webbers = (count: number) =>
      errorsHolding(
        'Xenos - Genestealer Cults',
        'Neophyte Hybrids',
        'genestealer-cults.neophyte-hybrids.neophyte-hybrid',
        9,
        'Webber',
        count,
      )
    expect([webbers(1), webbers(2)]).toEqual([[], ['takes at most 1 Webber, has 2']])
  })

  it('offers a Decimus Kill Team carbine Veteran no combat knife', () => {
    const { list, first } = firstOf('Imperium - Adeptus Astartes - Deathwatch', 'Decimus Kill Team')
    const choices = buildPick(loaded, first, list, {})!.choices
    expect(choices.flatMap((choice) => choice.options.map((option) => option.name))).not.toContain('Combat knife')
  })
})
