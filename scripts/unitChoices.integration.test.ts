import { beforeAll, describe, expect, it } from 'vitest'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import type { LoadedRules } from '../src/shared/rules'
import { combatLoadoutCandidates } from '../src/shared/combatLoadouts'
import { buildPick } from '../src/shared/vsDataBuild'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('options and size-bound wargear a datasheet builds with', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** The choices the builder offers a unit as it first adds it to a list, at `models` of its first model where given. */
  const choicesOf = (book: string, unit: string, models?: number) => {
    const list = { catalogueId: bookNamed(loaded, book), detachmentIds: [] }
    const first = firstPick(loaded, list, unitNamed(loaded, list.catalogueId, unit))
    const [model] = Object.keys(first.vs!.models)
    const pick = models ? { ...first, vs: { ...first.vs!, models: { [model!]: models } } } : first
    return buildPick(loaded, pick, list, {})!.choices
  }
  const offered = (book: string, unit: string, carrier: string) =>
    choicesOf(book, unit)
      .filter((choice) => choice.name.startsWith(carrier))
      .flatMap((choice) => choice.options.map((option) => option.name))

  it('offers the Yaegir Theyn a bolt revolver and plasma knife', () => {
    expect(offered('Xenos - Leagues of Votann', 'Hernkyn Yaegirs', 'Yaegir Theyn')).toContain('Bolt revolver and Plasma knife')
  })

  it('offers the Intercessor Sergeant a plasma pistol', () => {
    expect(offered('Imperium - Adeptus Astartes - Space Marines', 'Intercessor Squad', 'Intercessor Sergeant')).toContain('Plasma Pistol')
  })

  it('offers a Spectrus Kill Team its helix gauntlet', () => {
    expect(offered('Imperium - Adeptus Astartes - Deathwatch', 'Spectrus Kill Team', 'Kill Team Infiltrator')).toContain('Helix Gauntlet')
  })

  it.each(['Skorpekh Destroyers', 'Ophydian Destroyers'])('lets %s take a Plasmacyte for every three models', (unit) => {
    const plasmacytes = (models: number) =>
      choicesOf('Xenos - Necrons', unit, models).find((choice) => choice.options.some((option) => option.name === 'Plasmacyte'))?.room
    expect([3, 6].map(plasmacytes)).toEqual([1, 2])
  })

  describe("a Defiler's two replaceable slots", () => {
    const defiler = 'chaos-space-marines.defiler'
    const defilerTaking = (options: Record<string, Record<string, number>>, models = 1) => ({
      entryId: '429b-856c-7cb8-f6a2',
      vs: { models: { [`${defiler}.defiler`]: models }, options },
    })
    const lascannonAndElectroscourge = {
      [`${defiler}.defiler-heavy-missile-launcher`]: { [`${defiler}.hades-lascannon`]: 1 },
      [`${defiler}.defiler-heavy-baleflamer`]: { [`${defiler}.electroscourge`]: 1 },
    }

    // The loadout search judges each candidate's legality as pricing builds it, so no slot's weapon rules another out.
    it('offers every way of filling them in the loadout search', async () => {
      const data = {
        catalogueId: 'c8da-e875-58f7-f6d6',
        detachmentIds: [],
        limit: 2000,
        pickIndex: 0,
        picks: [defilerTaking(lascannonAndElectroscourge)],
      }
      // Either slot can take a weapon the other holds, and one loadout is one candidate whichever slot holds which.
      const loadouts = new Set<string>()
      for await (const batch of combatLoadoutCandidates(loaded, data, new AbortController().signal, rules))
        for (const candidate of batch.candidates) {
          const slot = (option: string) =>
            (candidate.wargear?.[`0:${defiler}.${option}`] ?? '').replace(`${defiler}.`, '').replace(/x1$/, '')
          loadouts.add(
            [slot('defiler-heavy-baleflamer') || 'heavy baleflamer', slot('defiler-heavy-missile-launcher') || 'heavy missile launcher']
              .toSorted()
              .join(' + '),
          )
        }
      expect([...loadouts]).toEqual(
        expect.arrayContaining([
          'electroscourge + hades-lascannon',
          'electroscourge + heavy baleflamer',
          'electroscourge + heavy missile launcher',
          'electroscourge + heavy-reaper-autocannon',
          'hades-lascannon + hades-lascannon',
          'hades-lascannon + heavy baleflamer',
          'hades-lascannon + heavy missile launcher',
          'hades-lascannon + heavy-reaper-autocannon',
          'heavy baleflamer + heavy missile launcher',
          'heavy baleflamer + heavy-reaper-autocannon',
          'heavy missile launcher + heavy-reaper-autocannon',
          'heavy-reaper-autocannon + heavy-reaper-autocannon',
        ]),
      )
    }, 300_000)
  })
})
