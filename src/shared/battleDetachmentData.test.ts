import { expect, it } from 'vitest'
import type { Stratagem } from '../core/battleStratagems'
import { detachmentRulesSchema } from '../contracts/schemas'
import { type BattleDetachmentData, selectedBattleDetachmentData } from './battleDetachmentData'

const card = (key: string, timing: Partial<Stratagem> = {}): Stratagem => ({ key, name: key, cp: 1, limit: 'phase', ...timing })
// Typed as VS Data types them: a limit and windows the cards' own reading has no field for.
const shroud = card('chaos-daemons.blood-legion.shroud', { limit: 'battle', windows: [{ phase: 'shooting', turn: 'opponent-turn' }] })
const rage = card('chaos-daemons.blood-legion.rage', { cp: 2, phases: ['fight'], turn: 'either' })
const rot = card('chaos-daemons.plague-legion.rot')
const oath = card('space-marines.gladius-task-force.oath')
const recovered = card('space-marines.gladius-task-force.recovered')
const anvil = card('space-marines.anvil-siege-force.wall')
const strike = card('patrol-rule:marines.strike.advance', { phases: ['movement'], turn: 'your-turn' })

// A book whose own cards print Gladius and Anvil, and which holds two Detachments another faction's rules file.
const data: BattleDetachmentData = {
  options: {
    blood: 'Blood Legion',
    plague: 'Plague Legion',
    gladius: 'Gladius Task Force',
    anvil: 'Anvil Siege Force',
  },
  records: {
    blood: { stratagems: [shroud, rage], written: [{ id: shroud.key, type: 'Battle Tactic' }] },
    plague: { stratagems: [rot], written: [] },
    gladius: { stratagems: [oath], written: [] },
  },
  patrols: { 'combat-patrol:marines.strike': { stratagems: [strike], written: [{ id: strike.key, type: null }] } },
  live: new Map([
    ['gladius-task-force', [oath, recovered]],
    ['anvil-siege-force', [anvil]],
  ]),
  details: new Map(),
  core: [],
  coreDetails: [],
  keywordRules: {},
  dataslate: null,
}
const offered = (names: string[], detachmentIds?: string[]) => selectedBattleDetachmentData(data, names, detachmentIds).stratagems

it('plays a bought borrowed Detachment’s recorded Stratagems with their typed limits and windows', () => {
  expect(offered(['Blood Legion'], ['blood'])).toEqual([shroud, rage])
  expect(selectedBattleDetachmentData(data, ['Blood Legion'], ['blood']).written).toEqual([{ key: shroud.key, type: 'Battle Tactic' }])
})

// Its patrol's name can be a Detachment's too, whose cards are matched play's.
it('plays a Combat Patrol’s own Stratagems, by the patrol its list saves', () => {
  const played = selectedBattleDetachmentData(data, ['Gladius Task Force'], ['combat-patrol:marines.strike'])
  expect([played.stratagems, played.written]).toEqual([[strike], [{ key: strike.key, type: null }]])
})

it('offers nothing from a Detachment the list stores but did not buy', () => {
  expect(offered(['Blood Legion'], ['plague', 'blood'])).toEqual([shroud, rage])
  expect(offered(['Gladius Task Force'], ['blood', 'gladius'])).toEqual([oath, recovered])
})

it('answers the core Stratagems alone for an army that takes no Detachment', () => {
  const { detachmentNames } = detachmentRulesSchema.parse({ catalogueId: 'titans', detachmentNames: [] })
  expect(selectedBattleDetachmentData({ ...data, core: [anvil] }, detachmentNames)).toMatchObject({ stratagems: [], core: [anvil] })
})

it('reads the book’s Detachment of each name where a request names them alone, as an older log does', () => {
  expect(offered(['Blood Legion'])).toEqual([shroud, rage])
})

// A battle once imported from BattleBase keeps a stored selection pricing dropped and names the Detachment its header gave.
it('reads a bought name by the book’s option of that name, never by a stored selection in its place', () => {
  expect(offered(['Plague Legion'], ['blood'])).toEqual([rot])
  expect(offered(['Bloodthirst Legion'], ['blood'])).toEqual([])
})

it('keeps the name-based pool when a stored roster predates purchased option IDs', () => {
  expect(offered(['Gladius Task Force', 'Anvil Siege Force'], ['gladius', 'anvil'])).toEqual([oath, recovered, anvil])
})

it('plays only the purchased record even if the display name names another option', () => {
  expect(selectedBattleDetachmentData(data, ['Gladius Task Force'], ['gladius', 'blood'], ['blood']).stratagems).toEqual([shroud, rage])
  expect(selectedBattleDetachmentData(data, ['Gladius Task Force'], ['anvil'], ['anvil']).stratagems).toEqual([anvil])
  expect(selectedBattleDetachmentData(data, ['Gladius Task Force'], ['gladius'], ['__proto__']).stratagems).toEqual([])
})

it('reads a stored selection that names an object’s own property as no record', () => {
  expect(offered(['Anvil Siege Force'], ['__proto__'])).toEqual([anvil])
})

// Two options whose names read the same, of which VS Data records only one: the other still claims its own name.
it('never plays a namesake’s record for an option VS Data doesn’t record', () => {
  const namesakes: BattleDetachmentData = {
    ...data,
    options: { gladius: 'Gladius Task Force', legends: 'Legends - Gladius Task Force' },
    records: { gladius: { stratagems: [rage], written: [] } },
  }
  const read = (detachmentIds?: string[]) => selectedBattleDetachmentData(namesakes, ['Gladius Task Force'], detachmentIds).stratagems
  expect(read(['legends'])).toEqual([oath, recovered])
  // Named alone, the name is neither option's alone, so the recorded one is not taken as its only match.
  expect(read()).toEqual([oath, recovered])
  expect(read(['gladius'])).toEqual([rage, oath, recovered])
  // A list that stores both and buys the Legends one reads that one, never its namesake's record.
  const legends = selectedBattleDetachmentData(namesakes, ['Legends - Gladius Task Force'], ['gladius', 'legends'])
  expect(legends.stratagems).toEqual([oath, recovered])
})
