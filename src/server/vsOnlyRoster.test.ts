import { describe, expect, it } from 'vitest'
import type { RosterPick, VsPick } from '../core/roster'
import { calculateRosterPrice } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, gladiusTaskForce, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const captain = 'space-marines.captain-in-gravis-armour'
const enhancement = (name: string) => `${gladiusTaskForce.id}.${name}`
const [adept, armour, laurels] = [enhancement('adept-of-the-codex'), enhancement('artificer-armour'), enhancement('laurels-of-triumph')]

/** The seed with a Captain in Gravis Armour and three of the Gladius Task Force's Enhancements, priced as the release prices them. */
const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    definitions: {
      unit: {
        [captain]: record('Captain in Gravis Armour', {
          faction: spaceMarines.faction,
          coreAbilities: [],
          factionKeywords: ['ADEPTUS ASTARTES'],
          keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
          sizes: [1],
        }),
      },
      model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
      enhancement: Object.fromEntries(
        [
          [adept, 'Adept of the Codex', { keywords: ['CAPTAIN'] }],
          [armour, 'Artificer Armour', { factionKeywords: ['ADEPTUS ASTARTES'] }],
          [laurels, 'Laurels of Triumph', { keywords: ['CHARACTER'] }],
        ].map(([id, name, admits]) => [
          id,
          record(name as string, { detachment: gladiusTaskForce.id, type: 'model', eligibility: { anyOf: [admits] } }),
        ]),
      ),
    },
    factions: [
      {
        id: spaceMarines.faction,
        detachments: [
          {
            id: gladiusTaskForce.id,
            dp: 3,
            enhancements: [
              { id: adept, points: 20 },
              { id: armour, points: 15 },
              { id: laurels, points: 20 },
            ],
          },
        ],
        units: [{ id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] }],
      },
    ],
  }),
)

/** The saved datasheet entry the frozen maps read as the Captain. */
const captainEntry = '152d-fdb1-dfcd-2251'

/** A list of picks as the builder first adds them, each with `held` on top, priced and checked as the list is. */
function listed(picks: { entryId: string; held?: Partial<VsPick> }[], limit: number = gladiusList.limit) {
  const list = { ...gladiusList, limit }
  const units: RosterPick[] = picks.map(({ entryId, held }) => ({ entryId, vs: { ...vsFirstPickOf(loaded, list, entryId)!, ...held } }))
  const priced = calculateRosterPrice({ ...list, detachmentIds: [...list.detachmentIds], disposition: null, units }, loaded, null)!
  return { ...priced, problems: priced.errors.map((error) => `${error.entryName}: ${error.message}`) }
}
const warlord = { warlord: `${captain}.captain` }

describe('a list of VS picks with no BSData definitions', () => {
  it('shelves each unit by its keywords', () => {
    const { units } = listed([{ entryId: intercessorSquad.entryId }, { entryId: captainEntry, held: warlord }])
    expect(units.map((unit) => unit.group)).toEqual(['battleline', 'character'])
  })

  it('prices a Captain with an Enhancement, and asks for the Warlord once', () => {
    expect(listed([{ entryId: captainEntry }]).problems).toEqual(['Army: needs a Warlord'])
    const { points, problems } = listed([{ entryId: captainEntry, held: { ...warlord, enhancement: adept } }])
    expect({ points, problems }).toEqual({ points: 110, problems: [] })
  })

  it('refuses a second Warlord, an Enhancement taken twice and Enhancements past the battle size’s', () => {
    const second = listed([
      { entryId: captainEntry, held: warlord },
      { entryId: captainEntry, held: warlord },
    ])
    expect(second.problems).toEqual(['Army: needs exactly 1 Warlord, has 2'])
    const twice = listed([
      { entryId: captainEntry, held: { ...warlord, enhancement: armour } },
      { entryId: captainEntry, held: { enhancement: armour } },
    ])
    expect(twice.problems).toEqual(['Captain in Gravis Armour: Artificer Armour is taken at most once'])
    const incursion = listed(
      [
        { entryId: captainEntry, held: { ...warlord, enhancement: adept } },
        { entryId: captainEntry, held: { enhancement: armour } },
        { entryId: captainEntry, held: { enhancement: laurels } },
      ],
      1000,
    )
    expect(incursion.problems).toContain('Captain in Gravis Armour: a roster takes at most 2 enhancements')
  })
})

describe('a VS pick kept in the release it was saved in', () => {
  // An earlier release fielded the squad with a Veteran Intercessor the current one no longer has, a CHARACTER model.
  const veteran = `${intercessorSquad.unit}.veteran-intercessor`
  const earlier = vsOnlyLoaded({
    definitions: {
      model: {
        [veteran]: record('Veteran Intercessor', { unit: intercessorSquad.unit, min: 0, max: 4, wargear: {}, keywords: ['CHARACTER'] }),
      },
    },
  })
  const current = vsOnlyCatalogue()
  const kept = { ...current, vsRosterIn: (version: string) => (version === 'earlier' ? (earlier.vsRoster ?? null) : null) }

  it('is shelved by that release, where its models make it a Character’s, not by the current one’s Battleline', () => {
    const pick: RosterPick = {
      entryId: intercessorSquad.entryId,
      rulesVersion: 'earlier',
      vs: { models: { [intercessorSquad.sergeant]: 1, [veteran]: 4 }, options: {} },
    }
    const list = { ...gladiusList, detachmentIds: [...gladiusList.detachmentIds], disposition: null }
    const { units } = calculateRosterPrice({ ...list, units: [pick] }, kept, null)!
    expect(units.map((unit) => [unit.name, unit.group])).toEqual([['Intercessor Squad', 'character']])
  })
})
