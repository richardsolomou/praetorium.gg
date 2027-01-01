import { expect, it } from 'vitest'
import { fieldedUnits, transportLoadOf } from '../core/battleUnits'
import { commandSchema } from '../core/commands'
import { rosterSnapshot } from '../core/rosterSnapshot'
import { vsTransport } from '../core/transport'
import { record } from '../core/vsRecord.fixtures'
import { calculateRosterPrice } from '../shared/pricing'
import { characterRecord, pricedUnit, spaceMarines, vsOnlyLoaded, vsOnlyProfiled } from './vsOnly.fixtures'

const team = 'space-marines.test-kill-team'
const veteran = `${team}.veteran`
const gravis = `${team}.gravis-veteran`
const embarking = `${team}.embarking`

function priceKillTeam(veterans: number, gravisVeterans: number, { limitedSave = false, linkedRider = false } = {}) {
  const riderName = linkedRider ? 'Heavy Veteran' : 'Gravis Veteran'
  const profile = { unit: team, movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 1 }
  const catalogue = vsOnlyProfiled(
    vsOnlyLoaded({
      definitions: {
        unit: {
          [team]: record('Aquila Kill Team', { ...characterRecord('Aquila Kill Team', []).data, sizes: [5], abilities: [embarking] }),
        },
        model: {
          [veteran]: record('Veteran', { unit: team, min: 4, max: 5, wargear: {} }),
          [gravis]: record(riderName, { unit: team, min: 0, max: 1, keywords: ['GRAVIS'], wargear: {} }),
        },
        'unit-profile': {
          [veteran]: record('Veteran', { ...profile, models: [veteran] }),
          [gravis]: record(riderName, {
            ...profile,
            models: [gravis],
            wounds: 3,
            ...(limitedSave ? { invulnerableSave: { roll: 5, against: 'ranged' } } : {}),
          }),
        },
      },
      factions: [{ id: spaceMarines.faction, detachments: [], units: [pricedUnit(team, 'Aquila Kill Team', 5, 100)] }],
      rules: [
        {
          kind: 'ability',
          id: embarking,
          aliases: [],
          name: 'Boarding Formation',
          summary: 'The Gravis Veterans ride with the rest of the unit.',
          data: {
            facts: {
              format: 'vs-data-facts',
              version: '1',
              fields: {
                embarking: {
                  with: 'own-unit',
                  models: linkedRider ? ['GRAVIS VETERAN'] : ['GRAVIS'],
                  space: 2,
                  ...(linkedRider ? { modelIds: [gravis] } : {}),
                },
              },
            },
          },
        },
      ],
    }),
  )
  const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [], disposition: null, limit: 2000 }
  const models = { [veteran]: veterans, ...(gravisVeterans ? { [gravis]: gravisVeterans } : {}) }
  const picks = [{ entryId: `vs:${team}`, vs: { models, options: {} } }]
  const price = calculateRosterPrice({ ...list, units: picks }, catalogue, null)!
  return { list, picks, price }
}

it.each([
  { source: 'the legacy selector', linkedRider: false },
  { source: 'the record ID after a rename', linkedRider: true },
])('keeps the Gravis model ID and its two transport places using $source', ({ linkedRider }) => {
  const { list, picks, price } = priceKillTeam(4, 1, { linkedRider })
  expect(price.units[0]?.modelLines).toContainEqual(expect.objectContaining({ model: gravis, models: 1 }))
  const roster = rosterSnapshot({ ...list, picks, id: 'list', name: 'Kill Team', waivedRules: [] }, price, [])
  const stored = commandSchema.parse(JSON.parse(JSON.stringify({ kind: 'attach-roster', roster })))
  if (stored.kind !== 'attach-roster' || !stored.roster.built) throw new Error('Expected a stored built roster')
  const passengers = fieldedUnits(stored.roster.built.units)
  expect(passengers[0]?.embarksWithOwnUnit).toMatchObject({ models: [gravis], space: 2 })
  expect(passengers[0]?.modelLines).toContainEqual(expect.objectContaining({ model: gravis, models: 1 }))

  const capacity = vsTransport({
    loads: [[{ limit: 12, count: 'models', selectors: ['ADEPTUS ASTARTES INFANTRY'] }]],
    excluded: [{ selectors: ['GRAVIS'] }],
  })!
  expect(transportLoadOf({ transportCapacity: capacity }, passengers)).toMatchObject([{ used: 6 }])
})

it('prices Wounds from fielded profiles when a save applies only against ranged attacks', () => {
  const mixed = priceKillTeam(4, 1, { limitedSave: true }).price.units[0]
  expect(mixed?.modelLines).toEqual(
    expect.arrayContaining([expect.objectContaining({ models: 4, wounds: 2 }), expect.objectContaining({ models: 1, wounds: 3 })]),
  )
  expect(priceKillTeam(5, 0, { limitedSave: true }).price.units[0]?.wounds).toBe(2)
})
