import { expect, it } from 'vitest'
import type { Roster } from '../core/battle'
import { commandSchema } from '../core/commands'
import { withFrozenChoiceLimits } from '../shared/choiceLimits'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { vsRecord } from './catalogue.fixtures'
import {
  gladiusList,
  gladiusTaskForce,
  intercessorSquad,
  spaceMarines,
  squadRecordWith,
  vsOnlyCatalogue,
  vsOnlyLoaded,
} from './vsOnly.fixtures'

const doctrines = 'space-marines.combat-doctrines'
const paragon = 'space-marines.codex-paragon'
const gladius = 'space-marines.gladius-doctrine'
const discipline = 'space-marines.codex-discipline'
const surge = 'space-marines.gladius-task-force.doctrinal-surge'
const elsewhere = 'space-marines.another-detachment.borrowed-doctrine'
const ref = (id: string) => ({ kind: 'ability', id })
const reroll = { role: 'attacker', attacks: ['melee'], rolls: { hitReroll: 'ones' } }
const combat = (reading: Record<string, unknown>) => ({
  readings: [reading],
  trees: [[{ reading: 0 }]],
  contexts: { 'own.many.known': 0, 'aura.many.known': 0 },
})
const option = (name: string) => ({ option: name, conditions: [{ kind: 'option' }], effects: [reroll] })
const rule = (id: string, name: string, fields: Record<string, unknown>) => ({
  kind: 'ability',
  id,
  aliases: [],
  summary: `${name} does something.`,
  name,
  data: { facts: { format: 'vs-data-facts', version: '1', fields } },
})

/**
 * Combat Doctrines picked once per battle, a second army rule that keeps both its options active, a Detachment rule that
 * puts its own selection in place and gives an extra use while the army has INFANTRY (and one while it has a VEHICLE),
 * an ability both squads hold that gives one more and holds them to Tactical Doctrine, and a Stratagem of the Detachment
 * that adds an army pick beside the rule's own (one no Detachment of the list holds adds none).
 */
const loaded = vsOnlyCatalogue(
  vsOnlyLoaded({
    definitions: {
      faction: { [spaceMarines.faction]: vsRecord('Adeptus Astartes', { armyRules: [doctrines, paragon] }) },
      detachment: {
        [gladiusTaskForce.id]: vsRecord('Gladius Task Force', { faction: spaceMarines.faction, rules: [gladius], stratagems: [surge] }),
      },
      unit: { [intercessorSquad.unit]: squadRecordWith({ abilities: [discipline] }) },
    },
    rules: [
      rule(doctrines, 'Combat Doctrines', {
        options: {
          selection: {
            choose: 1,
            at: [{ at: 'phase-start', phase: 'command', turn: 'own' }],
            repeat: 'once-per-battle',
            lasts: 'battle-round',
          },
        },
        combat: combat({ choices: [option('Devastator Doctrine'), option('Tactical Doctrine')], default: 0 }),
      }),
      rule(paragon, 'Codex Paragon', {
        combat: combat({
          choices: [{ conditions: [], effects: [{ ...reroll, activates: ['Devastator Doctrine', 'Tactical Doctrine'] }] }],
          default: 1,
        }),
      }),
      rule(gladius, 'Gladius Doctrine', {
        options: {
          overrides: [
            {
              rule: ref(doctrines),
              selection: { choose: 1, at: [{ at: 'round-start' }], repeat: 'free', lasts: 'battle-round', starts: ['Tactical Doctrine'] },
            },
          ],
          extraUses: [
            { rule: ref(doctrines), count: 1, whileArmyHas: ['INFANTRY'] },
            { rule: ref(doctrines), options: ['Devastator Doctrine'], count: 2, whileArmyHas: ['VEHICLE'] },
          ],
        },
      }),
      rule(discipline, 'Codex Discipline', {
        options: {
          extraUses: [{ rule: ref(doctrines), options: ['Tactical Doctrine'], count: 1 }],
          restricts: [{ rule: ref(doctrines), only: ['Tactical Doctrine'], units: ['INTERCESSOR SQUAD'] }],
        },
      }),
      ...[surge, elsewhere].map((id) =>
        rule(id, id === surge ? 'Doctrinal Surge' : 'Borrowed Doctrine', {
          options: { picks: [{ rule: ref(doctrines), to: 'army', with: 'adds' }] },
        }),
      ),
    ],
  }),
)

const squad = (key: string) => ({ key, entryId: intercessorSquad.entryId, name: 'Intercessor Squad', points: 80, models: 5 })
const pick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)! }
// A sender's own limits, which fielding never keeps.
const sent = [{ rule: 'Combat Doctrines', allActive: 'Forged Rule' }]
const fielded: Roster = {
  name: 'Marines',
  text: 'Intercessor Squad x2',
  built: {
    catalogueId: spaceMarines.catalogueId,
    revision: 'rev',
    limit: 2000,
    detachment: 'Gladius Task Force',
    disposition: null,
    detachmentIds: [...gladiusList.detachmentIds],
    picks: [pick, pick],
    printedDefaults: true,
    units: [squad('0-squad'), squad('1-squad')],
    choiceLimits: sent,
  },
}
// Stored and read back as the log keeps it.
const stored = (roster: Roster) => commandSchema.parse(JSON.parse(JSON.stringify({ kind: 'attach-roster', roster })))

it('freezes how the army picks its rules’ options from the records its list holds, dropping what the sender put there', () => {
  const command = stored(withFrozenChoiceLimits(fielded, loaded))
  expect(command.kind === 'attach-roster' && command.roster.built?.choiceLimits).toEqual([
    {
      rule: 'Combat Doctrines',
      selection: expect.objectContaining({ choose: 1, repeat: 'free', lasts: 'battle-round', starts: ['Tactical Doctrine'] }),
      selectionFrom: 'Gladius Doctrine',
      // Two squads hold Codex Discipline, which still gives its extra use once; the army has no VEHICLE.
      extraUses: [
        { source: 'Gladius Doctrine', count: 1 },
        { source: 'Codex Discipline', options: ['Tactical Doctrine'], count: 1 },
      ],
      restrictions: [{ source: 'Codex Discipline', only: ['Tactical Doctrine'], units: ['INTERCESSOR SQUAD'] }],
      allActive: 'Codex Paragon',
      addedBy: ['Doctrinal Surge'],
    },
  ])
})

it('freezes no limits from a rules version that records none, and still drops the sender’s', () =>
  expect(withFrozenChoiceLimits(fielded, vsOnlyCatalogue()).built).not.toHaveProperty('choiceLimits'))

it('reads a list whose limits a later version wrote with a value it does not know, as one with none', () => {
  const later = [{ rule: 'Combat Doctrines', selection: { choose: 1, at: [{ at: 'round-start' }], repeat: 'free', lasts: 'next-mission' } }]
  const command = stored({ ...fielded, built: { ...fielded.built!, choiceLimits: later as never } })
  expect(command.kind === 'attach-roster' && command.roster.built?.units).toHaveLength(2)
  expect(command.kind === 'attach-roster' && command.roster.built?.choiceLimits).toBeUndefined()
})
