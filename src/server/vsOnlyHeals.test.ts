import { expect, it } from 'vitest'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const squad = intercessorSquad.unit
const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
/** An Intercessor Squad rule as VS Data publishes it: a summary and its effect blocks, with no BSData profile behind it. */
const rule = (slug: string, name: string, fields: Record<string, unknown>) => ({
  kind: 'ability',
  id: `${squad}.${slug}`,
  aliases: [],
  name,
  summary: `${name} restores the unit between turns.`,
  data: { facts: { format: 'vs-data-facts', version: '1', fields } },
})

// VS Data types the first heal, leaves the second unresolved for a trigger it cannot state (as Cyber-static Canticles'),
// and types the third as models returning rather than wounds healed (`restores`), which no fight reads.
const rules = [
  rule('field-repairs', 'Field Repairs', {
    heals: { entries: [{ kind: 'unit', wounds: 1, when: { phase: 'command', turn: 'own' }, to: 'unit' }] },
  }),
  rule('battle-trance', 'Battle Trance', {
    heals: { unresolved: 'The heal follows a unit having fought, a trigger the block does not type.' },
  }),
  rule('reinforcements', 'Reinforcements', {
    restores: { entries: [{ kind: 'return', when: { phase: 'command', turn: 'own' }, to: 'unit', models: 1 }] },
  }),
]

const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    rules,
    definitions: {
      unit: {
        [squad]: record('Intercessor Squad', {
          faction: spaceMarines.faction,
          coreAbilities: [],
          factionKeywords: ['ADEPTUS ASTARTES'],
          keywords: ['BATTLELINE', 'EXPLOSIVES', 'IMPERIUM', 'INFANTRY', 'TACTICUS', 'ADEPTUS ASTARTES', 'INTERCESSOR SQUAD'],
          sizes: [5, 10],
          abilities: rules.map(({ id }) => id),
        }),
      },
    },
  }),
)

it('names each heal of a VS pick the simulator leaves out, by the VS Data record that leaves it unresolved or returns models', () => {
  const pick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)! }
  const recovery = rosterCombatant(loaded, null, {
    ...gladiusList,
    detachmentIds: [...gladiusList.detachmentIds],
    picks: [pick],
    pickIndex: 0,
  })?.recovery

  expect({ read: recovery?.rules.map((read) => read.name), unread: recovery?.unread }).toEqual({
    read: ['Field Repairs'],
    unread: [
      { name: 'Battle Trance', source: 'Intercessor Squad' },
      { name: 'Reinforcements', source: 'Intercessor Squad' },
    ],
  })
})
