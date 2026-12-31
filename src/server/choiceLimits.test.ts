import { describe, expect, it, vi } from 'vitest'
import { type ChoiceClock, choiceChangeBlocks, type FrozenChoiceLimit } from '../core/armyChoiceLimits'
import { type ArmyChoiceUse, type BattleMoment, type Command, type Roster, commandRefusal, reduceBattle } from '../core/battle'
import { PHASES } from '../core/battlePhases'
import { ALICE, BOB, PLAYERS, log, roster as opponentList, turns } from '../core/battle.fixtures'
import { battleChoices } from '../core/battleChoices'
import { commandSchema } from '../core/commands'
import { withFrozenCpGains } from '../shared/abilityCpGains'
import { withFrozenChoiceLimits } from '../shared/choiceLimits'
import { datasheetCombatant } from '../shared/rosterCombatRules'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { record } from '../core/vsRecord.fixtures'
import { withFrozenCombat } from './rosterUsage'
import {
  characterRecord,
  gladiusList,
  gravisCaptain,
  gravisCaptainRecords,
  joinedRecords,
  gladiusTaskForce,
  intercessorSquad,
  spaceMarines,
  squadProfileRecords,
  squadRecordWith,
  vsOnlyCatalogue,
  vsOnlyLoaded,
  vsOnlyProfiled,
  type VsOnlyRecords,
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
 * an ability both squads hold that gives one more, holds them to Tactical Doctrine and adds an army pick beside the
 * rule's own, and a Stratagem of the Detachment that adds one too (one no Detachment of the list holds adds none). The squads have
 * `squadKeywords` where given, else their own, and the records of `more` join them.
 */
const loadedWith = (squadKeywords?: string[], more: VsOnlyRecords = {}) =>
  vsOnlyCatalogue(
    vsOnlyLoaded(
      joinedRecords(
        {
          definitions: {
            faction: { [spaceMarines.faction]: record('Adeptus Astartes', { armyRules: [doctrines, paragon] }) },
            detachment: {
              [gladiusTaskForce.id]: record('Gladius Task Force', {
                faction: spaceMarines.faction,
                rules: [gladius],
                stratagems: [surge],
              }),
            },
            unit: {
              [intercessorSquad.unit]: squadRecordWith({ abilities: [discipline], ...(squadKeywords ? { keywords: squadKeywords } : {}) }),
            },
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
              options: { picks: [{ rule: ref(doctrines), to: 'army', all: true, lasts: 'battle' }] },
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
                    selection: {
                      choose: 1,
                      at: [{ at: 'round-start' }],
                      repeat: 'free',
                      lasts: 'battle-round',
                      starts: ['Tactical Doctrine'],
                    },
                  },
                ],
                extraUses: [
                  { rule: ref(doctrines), count: 1, whileArmyHas: ['INFANTRY'] },
                  { rule: ref(doctrines), options: ['Devastator Doctrine'], count: 2, whileArmyHas: ['VEHICLE'] },
                ],
                // Neither adds an army pick: one goes to a unit, the other replaces the army's.
                picks: [
                  { rule: ref(doctrines), to: 'unit', with: 'adds' },
                  { rule: ref(doctrines), to: 'army', with: 'replaces' },
                ],
              },
            }),
            rule(discipline, 'Codex Discipline', {
              options: {
                extraUses: [{ rule: ref(doctrines), options: ['Tactical Doctrine'], count: 1 }],
                restricts: [{ rule: ref(doctrines), only: ['Tactical Doctrine'], units: ['INTERCESSOR SQUAD'] }],
                picks: [{ rule: ref(doctrines), to: 'army', with: 'adds' }],
              },
            }),
            ...[surge, elsewhere].map((id) =>
              rule(id, id === surge ? 'Doctrinal Surge' : 'Borrowed Doctrine', {
                options: { picks: [{ rule: ref(doctrines), to: 'army', with: 'adds' }] },
              }),
            ),
          ],
        },
        more,
      ),
    ),
  )
const loaded = loadedWith()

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

it('projects the option menu and its activation by record and gives the allowance only to that menu', () => {
  const menu = `${intercessorSquad.unit}.drills`
  const giver = `${intercessorSquad.unit}.drill-instructor`
  const catalogue = vsOnlyProfiled(
    vsOnlyLoaded(
      joinedRecords(squadProfileRecords, {
        definitions: { unit: { [intercessorSquad.unit]: squadRecordWith({ abilities: [menu, giver] }) } },
        rules: [
          rule(menu, 'Drills', {
            options: { offered: ['Drills'] },
            combat: combat({ choices: [option('Aim'), option('Advance')], default: 0 }),
          }),
          rule(giver, 'Drill Instructor', {
            options: { picks: [{ rule: ref(menu), to: 'unit' }], allowances: [{ options: 'Drills', limit: 2 }] },
            combat: combat({ choices: [{ conditions: [], effects: [{ ...reroll, activates: ['Aim', 'Advance'] }] }], default: 1 }),
          }),
        ],
      }),
    ),
  )
  const entryId = intercessorSquad.entryId
  const vs = vsFirstPickOf(catalogue, gladiusList, entryId)!
  const { rules, battleChoiceAllowances } = datasheetCombatant(catalogue, null, {
    ...gladiusList,
    detachmentIds: [...gladiusList.detachmentIds],
    picks: [{ entryId, vs }],
    pickIndex: 0,
  })!
  const drills = rules.find(({ name }) => name === 'Drills')!
  const target = { rule: 'Drills', ruleRecord: `ability:${menu}` }
  expect(drills.choiceRuleRecord).toBe(target.ruleRecord)
  expect(rules.find(({ name }) => name === 'Drill Instructor')?.choiceTargets).toEqual([target])
  expect(battleChoiceAllowances).toEqual([{ options: 'Drills', limit: 2, rules: ['Drills'], targets: [target] }])

  const namesake = { ...drills, id: 'unit:other-drills', choiceRuleRecord: 'ability:test.other-drills' }
  expect(
    battleChoices([...rules, namesake], battleChoiceAllowances)
      .filter((choice) => choice.rule.name === 'Drills')
      .map((choice) => [choice.rule.choiceRuleRecord, choice.limit]),
  ).toEqual([
    [target.ruleRecord, 2],
    [namesake.choiceRuleRecord, 1],
  ])
})

it('freezes how the army picks its rules’ options from the records its list holds, dropping what the sender put there', () => {
  const command = stored(withFrozenChoiceLimits(fielded, loaded))
  expect(command.kind === 'attach-roster' && command.roster.built?.choiceLimits).toEqual([
    {
      rule: 'Combat Doctrines',
      ruleRecord: `ability:${doctrines}`,
      selection: expect.objectContaining({ choose: 1, repeat: 'free', lasts: 'battle-round', starts: ['Tactical Doctrine'] }),
      selectionFrom: 'Gladius Doctrine',
      // Two squads hold Codex Discipline, which still gives its extra use once; the army has no VEHICLE.
      extraUses: [
        { source: 'Gladius Doctrine', count: 1 },
        { source: 'Codex Discipline', options: ['Tactical Doctrine'], count: 1 },
      ],
      restrictions: [{ source: 'Codex Discipline', only: ['Tactical Doctrine'], units: ['INTERCESSOR SQUAD'] }],
      allActive: 'Codex Paragon',
      addedBy: ['Codex Discipline', 'Doctrinal Surge'],
    },
  ])
})

// A faction-only army fields no units, so neither the extra uses its units would bring nor a `whileArmyHas` can be told.
it('freezes no limits for a list that fields no units, and still drops the sender’s', () =>
  expect(withFrozenChoiceLimits({ ...fielded, built: { ...fielded.built!, picks: [], units: [] } }, loaded).built).not.toHaveProperty(
    'choiceLimits',
  ))

it('freezes no limits from a rules version that records none, and still drops the sender’s', () => {
  // Its units are placed, so the freeze reads every rule and finds none with a limit.
  const plain = catalogueWith(['x.plain'], [], [rule('x.plain', 'Plain', {})])
  expect([withFrozenChoiceLimits(fielded, plain).built, withFrozenChoiceLimits(fielded, vsOnlyCatalogue()).built]).toEqual([
    expect.not.objectContaining({ choiceLimits: expect.anything() }),
    expect.not.objectContaining({ choiceLimits: expect.anything() }),
  ])
})

it('reads a list whose limits a later version wrote with a value it does not know, as one with none', () => {
  const later = [{ rule: 'Combat Doctrines', selection: { choose: 1, at: [{ at: 'round-start' }], repeat: 'free', lasts: 'next-mission' } }]
  const command = stored({ ...fielded, built: { ...fielded.built!, choiceLimits: later as never } })
  expect(command.kind === 'attach-roster' && command.roster.built?.units).toHaveLength(2)
  expect(command.kind === 'attach-roster' && command.roster.built?.choiceLimits).toBeUndefined()
})

vi.mock('./app', () => ({ app: vi.fn() }))
const limitsOf = (roster: Roster) => {
  const command = stored(roster)
  return command.kind === 'attach-roster' ? command.roster.built?.choiceLimits : undefined
}
/** A list of the squads under army rules `armyRules` and the Detachment's `detachmentRules`, each of `rules`. */
const catalogueWith = (armyRules: string[], detachmentRules: string[], rules: ReturnType<typeof rule>[]) =>
  vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        faction: { [spaceMarines.faction]: record('Adeptus Astartes', { armyRules }) },
        detachment: { [gladiusTaskForce.id]: record('Gladius Task Force', { faction: spaceMarines.faction, rules: detachmentRules }) },
      },
      rules,
    }),
  )
const free = { choose: 1, at: [{ at: 'round-start' }], repeat: 'free', lasts: 'battle-round' }
const activating = (options: string[], fields: Record<string, unknown> = {}) => ({ ...reroll, activates: options, ...fields })

it('freezes a rule that has one kind of limit alone, and its own selection where no rule overrides it', () => {
  const alone = catalogueWith(
    ['x.selected', 'x.extra', 'x.held'],
    ['x.giver'],
    [
      rule('x.selected', 'Selected', { options: { selection: free } }),
      rule('x.extra', 'Extra', {}),
      rule('x.held', 'Held', {}),
      rule('x.giver', 'Giver', {
        options: {
          extraUses: [{ rule: ref('x.extra'), count: 1 }],
          restricts: [{ rule: ref('x.held'), only: ['One'], units: ['INTERCESSOR SQUAD'] }],
        },
      }),
    ],
  )
  expect(limitsOf(withFrozenChoiceLimits(fielded, alone))).toEqual([
    { rule: 'Selected', ruleRecord: 'ability:x.selected', selection: expect.objectContaining({ repeat: 'free' }) },
    { rule: 'Extra', ruleRecord: 'ability:x.extra', extraUses: [{ source: 'Giver', count: 1 }] },
    { rule: 'Held', ruleRecord: 'ability:x.held', restrictions: [{ source: 'Giver', only: ['One'], units: ['INTERCESSOR SQUAD'] }] },
  ])
})

it('freezes namesakes separately and applies the first override to the named record alone', () => {
  const twice = catalogueWith(
    ['x.drills', 'x.selected', 'x.first'],
    ['x.drills-again', 'x.second'],
    [
      rule('x.drills', 'Drills', { options: { selection: free } }),
      rule('x.drills-again', 'Drills', { options: { selection: { ...free, repeat: 'once-per-battle' } } }),
      rule('x.selected', 'Selected', {}),
      rule('x.first', 'First', {
        options: {
          overrides: [
            { rule: ref('x.selected'), selection: { ...free, lasts: 'phase' } },
            { rule: ref('x.drills-again'), selection: { ...free, lasts: 'battle', repeat: 'once-per-battle' } },
          ],
          extraUses: [{ rule: ref('x.drills-again'), count: 1 }],
        },
      }),
      rule('x.second', 'Second', { options: { overrides: [{ rule: ref('x.selected'), selection: { ...free, lasts: 'battle' } }] } }),
    ],
  )
  expect(limitsOf(withFrozenChoiceLimits(fielded, twice))).toEqual([
    { rule: 'Drills', ruleRecord: 'ability:x.drills', selection: expect.objectContaining({ repeat: 'free' }) },
    { rule: 'Selected', ruleRecord: 'ability:x.selected', selection: expect.objectContaining({ lasts: 'phase' }), selectionFrom: 'First' },
    {
      rule: 'Drills',
      ruleRecord: 'ability:x.drills-again',
      selection: expect.objectContaining({ lasts: 'battle', repeat: 'once-per-battle' }),
      selectionFrom: 'First',
      extraUses: [{ source: 'First', count: 1 }],
    },
  ])
})

it('keeps every option of a rule active only where another rule’s starting choice, for no units of its own, activates them all', () => {
  const rules = catalogueWith(
    ['x.wide', 'x.single', 'x.partial', 'x.scoped', 'x.guarded', 'x.self', 'x.late', 'x.second'],
    [],
    [
      // Activates Single's one option and one of Partial's two.
      rule('x.wide', 'Wide', { combat: combat({ choices: [{ conditions: [], effects: [activating(['Five', 'Three'])] }], default: 1 }) }),
      rule('x.single', 'Single', { combat: combat({ choices: [option('Five')], default: 0 }) }),
      rule('x.partial', 'Partial', { combat: combat({ choices: [option('Three'), option('Four')], default: 0 }) }),
      // Starts on a choice for INFANTRY units alone.
      rule('x.scoped', 'Scoped', {
        combat: combat({
          choices: [
            {
              option: 'Scoped',
              conditions: [{ kind: 'option' }, { kind: 'for-units', keywords: ['INFANTRY'] }],
              effects: [activating(['Eight', 'Nine'])],
            },
          ],
          default: 1,
        }),
      }),
      rule('x.guarded', 'Guarded', { combat: combat({ choices: [option('Eight'), option('Nine')], default: 0 }) }),
      // Starts on a choice that activates its own options.
      rule('x.self', 'Self', {
        combat: combat({
          choices: [{ option: 'Six', conditions: [{ kind: 'option' }], effects: [activating(['Six', 'Seven'])] }, option('Seven')],
          default: 1,
        }),
      }),
      rule('x.late', 'Late', { combat: combat({ choices: [option('Ten'), option('Eleven')], default: 0 }) }),
      // Starts on its second choice, which activates both of Late's.
      rule('x.second', 'Second Start', {
        combat: combat({
          choices: [option('Off'), { option: 'On', conditions: [{ kind: 'option' }], effects: [activating(['Ten', 'Eleven'])] }],
          default: 2,
        }),
      }),
    ],
  )
  expect(limitsOf(withFrozenChoiceLimits(fielded, rules))).toEqual([
    { rule: 'Late', ruleRecord: 'ability:x.late', allActive: 'Second Start' },
  ])
})

it('reads a rule’s options as its shown reading names them, and a starting choice for selected units as none for the army', () => {
  const rules = catalogueWith(
    ['x.dread', 'x.paragon', 'x.guarded', 'x.halo'],
    [],
    [
      // Its compiled reading names two of its four options, as Harbingers of Dread's names two of seven.
      rule('x.dread', 'Dread', {
        options: { selection: free },
        combat: combat({
          choices: [option('Two'), option('Three')],
          default: 0,
          shown: { choices: ['Two', 'Three', 'Four', 'Five'].map(option), default: 0 },
        }),
      }),
      rule('x.paragon', 'Paragon', {
        combat: combat({ choices: [{ conditions: [], effects: [activating(['Two', 'Three'])] }], default: 1 }),
      }),
      rule('x.guarded', 'Guarded', { combat: combat({ choices: [option('Eight'), option('Nine')], default: 0 }) }),
      // Starts on a choice only the units a player selects have.
      rule('x.halo', 'Halo', {
        combat: combat({ choices: [{ selected: 'HALO', conditions: [], effects: [activating(['Eight', 'Nine'])] }], default: 1 }),
      }),
    ],
  )
  expect(limitsOf(withFrozenChoiceLimits(fielded, rules))).toEqual([
    { rule: 'Dread', ruleRecord: 'ability:x.dread', selection: expect.objectContaining({ repeat: 'free' }) },
  ])
})

it('keeps the army’s limits beside a unit whose own ability or Enhancement keeps every option active for that unit', () => {
  // As Logan Grimnar's Guile of the Wolf keeps every Combat Doctrines option active for his unit, as Marneus Calgar's
  // does outside Blade of Ultramar, and Voice of the Tyrant every Tyrannical Motivation one for its bearer's: the army
  // still picks one each Command phase, a doctrine once per battle, and a repeat is refused.
  const ownCommandPick = { choose: 1, at: [{ at: 'phase-start', phase: 'command', turn: 'own' }], lasts: 'next-own-command-phase' }
  const forThisUnit = (options: string[]) => combat({ choices: [{ conditions: [], effects: [activating(options)] }], default: 1 })
  const held = (abilities: string[]) =>
    vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          faction: { [spaceMarines.faction]: record('Adeptus Astartes', { armyRules: ['x.doctrines', 'x.motivation'] }) },
          detachment: {
            [gladiusTaskForce.id]: record('Gladius Task Force', { faction: spaceMarines.faction, rules: [], enhancements: ['x.voice'] }),
          },
          enhancement: {
            'x.voice': record('Voice of the Tyrant', { detachment: gladiusTaskForce.id, type: 'model', eligibility: { anyOf: [{}] } }),
          },
          unit: { [intercessorSquad.unit]: squadRecordWith({ abilities }) },
        },
        factions: [
          {
            id: spaceMarines.faction,
            detachments: [{ id: gladiusTaskForce.id, dp: 3, enhancements: [{ id: 'x.voice', points: 20 }] }],
            units: [],
          },
        ] as never,
        rules: [
          rule('x.doctrines', 'Combat Doctrines', {
            options: { selection: { ...ownCommandPick, repeat: 'once-per-battle' } },
            combat: combat({ choices: [option('Devastator'), option('Tactical')], default: 0 }),
          }),
          rule('x.motivation', 'Tyrannical Motivation', {
            options: { selection: { ...ownCommandPick, repeat: 'free' } },
            combat: combat({ choices: [option('Unbowed'), option('Unrelenting')], default: 0 }),
          }),
          rule('x.guile', 'Guile of the Wolf', { combat: forThisUnit(['Devastator', 'Tactical']) }),
          rule('x.adept', 'Codex Adept', { combat: forThisUnit(['Devastator', 'Tactical']) }),
          rule('x.voice', 'Voice of the Tyrant', { combat: forThisUnit(['Unbowed', 'Unrelenting']) }),
        ],
      }),
    )
  const enhanced = { ...pick, vs: { ...pick.vs, enhancement: 'x.voice' } }
  const armies = [
    withFrozenChoiceLimits(fielded, held(['x.guile'])),
    withFrozenChoiceLimits(fielded, held(['x.adept'])),
    withFrozenChoiceLimits({ ...fielded, built: { ...fielded.built!, picks: [pick, enhanced] } }, held([])),
  ]
  const press = (name: string, picked: string, alongside?: string[]): Command => ({
    kind: 'use-army-choice',
    rule: name,
    option: picked,
    ...(alongside ? { alongside } : {}),
  })
  const refusals = (army: Roster) => {
    const state = reduceBattle(
      PLAYERS,
      log(
        [ALICE, stored(army)],
        [BOB, opponentList('Tyranids')],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
        [ALICE, press('Combat Doctrines', 'Devastator')],
        [ALICE, press('Tyrannical Motivation', 'Unbowed')],
        ...turns(6, ALICE),
        ...turns(6, BOB),
      ),
    )
    return [press('Combat Doctrines', 'Devastator'), press('Tyrannical Motivation', 'Unrelenting', ['Unbowed'])].map(
      (command) => commandRefusal(state, ALICE, command)?.message,
    )
  }
  const frozen = [
    {
      rule: 'Combat Doctrines',
      ruleRecord: 'ability:x.doctrines',
      selection: expect.objectContaining({ choose: 1, repeat: 'once-per-battle' }),
    },
    {
      rule: 'Tyrannical Motivation',
      ruleRecord: 'ability:x.motivation',
      selection: expect.objectContaining({ choose: 1, repeat: 'free' }),
    },
  ]
  const refused = [
    'Devastator was already used this battle, and no extra use is left. Update Praetorium if it still offers this pick',
    'Tyrannical Motivation can’t pick that many options at once. Update Praetorium if it still offers this pick',
  ]
  expect(armies.map((army) => [limitsOf(army), refusals(army)])).toEqual(armies.map(() => [frozen, refused]))
})

it('gives an extra use while the army has a unit its keywords name, however few of its units have them', () => {
  // A squad without VEHICLE beside a Captain with it.
  const mixed = loadedWith(
    undefined,
    joinedRecords(gravisCaptainRecords, {
      definitions: { unit: { [gravisCaptain.unit]: characterRecord('Captain in Gravis Armour', ['CHARACTER', 'VEHICLE']) } },
    }),
  )
  const captain = { entryId: gravisCaptain.entryId, vs: vsFirstPickOf(mixed, gladiusList, gravisCaptain.entryId)! }
  const withCaptain: Roster = {
    ...fielded,
    built: {
      ...fielded.built!,
      picks: [pick, captain],
      units: [
        squad('0-squad'),
        { key: '1-captain', entryId: gravisCaptain.entryId, name: 'Captain in Gravis Armour', points: 90, models: 1 },
      ],
    },
  }
  const vehicleUse = { source: 'Gladius Doctrine', options: ['Devastator Doctrine'], count: 2 }
  const kept = (roster: Roster, catalogue: typeof loaded) =>
    limitsOf(withFrozenChoiceLimits(roster, catalogue))?.[0]?.extraUses?.some((use) => JSON.stringify(use) === JSON.stringify(vehicleUse))
  expect([kept(fielded, loadedWith(['INFANTRY', 'VEHICLE', 'INTERCESSOR SQUAD'])), kept(withCaptain, mixed)]).toEqual([true, true])
})

it('cuts a rule’s name down to the length a stored name may have, keeping its limits', () => {
  const name = `Doctrine ${'of an Unusually Long Name '.repeat(4)}`
  const limits = limitsOf(
    withFrozenChoiceLimits(fielded, catalogueWith(['x.long'], [], [rule('x.long', name, { options: { selection: free } })])),
  )
  expect(limits?.map((limit) => [name.startsWith(limit.rule), limit.rule.length <= 80, limit.selection?.repeat])).toEqual([
    [true, true, 'free'],
  ])
})

it('keeps the limits that parse when one rule’s limits would refuse the list, and caps a rule’s extra uses and restrictions', () => {
  const many = catalogueWith(
    ['x.capped', 'x.refused'],
    ['x.giver'],
    [
      rule('x.capped', 'Capped', {}),
      rule('x.refused', 'Refused', {}),
      rule('x.giver', 'Giver', {
        options: {
          extraUses: Array.from({ length: 17 }, () => ({ rule: ref('x.capped'), count: 1 })),
          restricts: [
            ...Array.from({ length: 17 }, () => ({ rule: ref('x.capped'), only: ['One'], units: ['INFANTRY'] })),
            // 17 options are more than one restriction may name.
            { rule: ref('x.refused'), only: Array.from({ length: 17 }, (_, at) => `Option ${at}`), units: ['INFANTRY'] },
          ],
        },
      }),
    ],
  )
  const limits = limitsOf(withFrozenChoiceLimits(fielded, many))
  expect([limits?.map((limit) => limit.rule), limits?.[0]?.extraUses?.length, limits?.[0]?.restrictions?.length]).toEqual([
    ['Capped'],
    16,
    16,
  ])
})

it('freezes the limits of as many rules as a list may hold', () => {
  const ids = Array.from({ length: 25 }, (_, at) => `x.rule-${at}`)
  const rules = ids.map((id, at) => rule(id, `Rule ${at}`, { options: { selection: free } }))
  expect(limitsOf(withFrozenChoiceLimits(fielded, catalogueWith(ids, [], rules)))).toHaveLength(24)
})

it('fields a list with no built army as it came, and one whose rules can’t be read without the sender’s limits', () => {
  const unbuilt: Roster = { name: 'Marines', text: 'Intercessor Squad x2' }
  const unreadable = Object.create(loaded, {
    vsRoster: {
      get: () => {
        throw new Error('unreadable')
      },
    },
  })
  expect([withFrozenChoiceLimits(unbuilt, loaded), withFrozenChoiceLimits(fielded, unreadable).built]).toEqual([
    unbuilt,
    expect.not.objectContaining({ choiceLimits: expect.anything() }),
  ])
})

it('freezes the army’s pick limits on every list the service fields', async () =>
  // The sender's own limit names Forged Rule; the frozen one names Codex Paragon.
  expect((await withFrozenCombat(fielded, loaded, null)).built?.choiceLimits?.map((limit) => limit.allActive)).toEqual(['Codex Paragon']))

it('fields a list with the CP gains and pick limits that reading its units for each would freeze', async () => {
  const vox = 'space-marines.vox-relay'
  const both = loadedWith(undefined, {
    definitions: { unit: { [intercessorSquad.unit]: squadRecordWith({ abilities: [discipline, vox] }) } },
    rules: [rule(vox, 'Vox Relay', { cpGain: { timing: { at: 'round-start' } } })],
  })
  const { frozenCombat: _combat, ...list } = await withFrozenCombat(fielded, both, null)
  expect(list).toEqual(withFrozenChoiceLimits(withFrozenCpGains(fielded, both), both))
  expect([
    list.built?.units.map((unit) => unit.cpGains?.map((gain) => gain.ability)),
    list.built?.choiceLimits?.flatMap((limit) => limit.extraUses ?? []).some((use) => use.source === 'Codex Discipline'),
  ]).toEqual([[['Vox Relay'], ['Vox Relay']], true])
})

it('keeps a selection at a battle moment and a roll whose duplicates have no effect through the stored log', () => {
  const selection = {
    choose: 1,
    roll: { count: 2, spends: false, duplicates: 'no-effect' },
    at: [{ moment: 'battle-start' }],
    repeat: 'free',
    lasts: 'battle',
  }
  expect(limitsOf({ ...fielded, built: { ...fielded.built!, choiceLimits: [{ rule: 'Combat Doctrines', selection }] as never } })).toEqual([
    { rule: 'Combat Doctrines', selection },
  ])
})

// Nurgle's Gift and the four rules that change its pick, each record's `options` as VS Data v1.3.1 releases it
// (rules-mfm-1-7-v1.3.1), under the Space Marines fixture's faction and Detachment IDs.
describe('Nurgle’s Gift as the v1.3.1 records freeze it', () => {
  const gift = 'death-guard.nurgles-gift-aura'
  const maladies = 'death-guard.champions-of-contagion.manifold-maladies'
  const ingredient = 'death-guard.champions-of-contagion.final-ingredient'
  const cornucophagus = 'death-guard.champions-of-contagion.cornucophagus'
  const pox = 'death-guard.paragons-of-putrescence.host-of-the-hybridised-pox'
  const NAMES: Record<string, string> = {
    [ingredient]: 'Final Ingredient',
    [cornucophagus]: 'Cornucophagus',
    [pox]: 'Host of the Hybridised Pox',
  }
  const plagues = ['Skullsquirm Blight', 'Rattlejoint Ague', 'Scabrous Soulrot']
  const giftPick = (to: 'army' | 'unit') => ({
    options: { picks: [{ lasts: 'battle', limit: 'once-per-battle', rule: ref(gift), to, with: 'adds' }] },
  })
  const records = [
    rule(gift, 'Nurgle’s Gift (Aura)', {
      options: { offered: ['Plagues'], selection: { at: [{ at: 'battle-formations' }], choose: 1, lasts: 'battle', repeat: 'free' } },
      combat: combat({ choices: plagues.map((plague) => ({ ...option(plague), armyWide: true })), default: 0 }),
    }),
    rule(maladies, 'Manifold Maladies', {
      combat: null,
      options: {
        overrides: [
          {
            rule: ref(gift),
            selection: { at: [{ at: 'battle-formations' }, { at: 'round-start' }], choose: 1, lasts: 'battle', repeat: 'free' },
          },
        ],
      },
    }),
    rule(ingredient, NAMES[ingredient]!, giftPick('army')),
    rule(cornucophagus, NAMES[cornucophagus]!, giftPick('unit')),
    rule(pox, NAMES[pox]!, giftPick('unit')),
  ]
  /** A Death Guard list under `detachmentRules`, its second squad bearing `enhancement`. */
  const army = (detachmentRules: string[], enhancement?: string): Roster => {
    const enhancements = enhancement ? [enhancement] : []
    const catalogue = vsOnlyCatalogue(
      vsOnlyLoaded({
        definitions: {
          faction: { [spaceMarines.faction]: record('Death Guard', { armyRules: [gift] }) },
          detachment: {
            [gladiusTaskForce.id]: record('Champions of Contagion', {
              faction: spaceMarines.faction,
              rules: detachmentRules,
              enhancements,
            }),
          },
          enhancement: Object.fromEntries(
            enhancements.map((id) => [
              id,
              record(NAMES[id]!, { detachment: gladiusTaskForce.id, type: 'model', eligibility: { anyOf: [{}] } }),
            ]),
          ),
          unit: { [intercessorSquad.unit]: squadRecordWith({ abilities: [] }) },
        },
        factions: [
          {
            id: spaceMarines.faction,
            detachments: [{ id: gladiusTaskForce.id, dp: 3, enhancements: enhancements.map((id) => ({ id, points: 20 })) }],
            units: [],
          },
        ] as never,
        rules: records,
      }),
    )
    const bearer = enhancement ? { ...pick, vs: { ...pick.vs, enhancement } } : pick
    return withFrozenChoiceLimits({ ...fielded, built: { ...fielded.built!, picks: [pick, bearer] } }, catalogue)
  }
  const press = (picked: string, alongside?: string[]): Command => ({
    kind: 'use-army-choice',
    rule: 'Nurgle’s Gift (Aura)',
    option: picked,
    ...(alongside ? { alongside } : {}),
  })
  /** Round 2's answers, Rattlejoint Ague picked at battle formations: a new Gift alone, and one beside it, then what is active. */
  const round2 = (list: Roster) => {
    const entries: [string, Command][] = [
      [ALICE, stored(list)],
      [BOB, opponentList('Tyranids')],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      [ALICE, press('Rattlejoint Ague')],
      ...turns(6, ALICE),
      ...turns(6, BOB),
    ]
    const start = reduceBattle(PLAYERS, log(...entries))
    const beside = press('Scabrous Soulrot', ['Rattlejoint Ague'])
    const after = reduceBattle(PLAYERS, log(...entries, [ALICE, beside]))
    return {
      alone: commandRefusal(start, ALICE, press('Scabrous Soulrot'))?.code ?? null,
      beside: commandRefusal(start, ALICE, beside)?.code ?? null,
      active: after.players[0]!.choiceUses.filter((use) => use.round === 2).map((use) => [use.option, use.carried]),
    }
  }
  const once = {
    rule: 'Nurgle’s Gift (Aura)',
    ruleRecord: `ability:${gift}`,
    selection: expect.objectContaining({ choose: 1, at: [{ moment: 'battle-formations' }], repeat: 'free', lasts: 'battle' }),
  }
  const eachRound = {
    rule: 'Nurgle’s Gift (Aura)',
    ruleRecord: `ability:${gift}`,
    selection: expect.objectContaining({ at: [{ moment: 'battle-formations' }, expect.objectContaining({ moment: 'round-start' })] }),
    selectionFrom: 'Manifold Maladies',
  }

  it('picks one Gift for the battle', () => {
    const list = army([])
    expect([limitsOf(list), round2(list)]).toEqual([[once], { alone: 'pick-limit', beside: 'pick-limit', active: expect.anything() }])
  })

  it('picks a new Gift in place of the last as each round begins under Manifold Maladies', () => {
    const list = army([maladies])
    expect([limitsOf(list), round2(list)]).toEqual([[eachRound], { alone: null, beside: 'pick-limit', active: expect.anything() }])
  })

  it('takes a second Gift for the army beside the first while Final Ingredient adds one', () => {
    const list = army([maladies], ingredient)
    expect([limitsOf(list), round2(list)]).toEqual([
      [{ ...eachRound, addedBy: ['Final Ingredient'] }],
      {
        alone: null,
        beside: null,
        active: [
          ['Rattlejoint Ague', true],
          ['Scabrous Soulrot', undefined],
        ],
      },
    ])
  })

  // Both give their bearer's unit a second Gift, its own pick on the datasheet: the army's limits stay as they are.
  it.each([
    ['Cornucophagus', cornucophagus],
    ['Host of the Hybridised Pox', pox],
  ])('leaves the army one Gift beside %s', (_, enhancement) => {
    const list = army([], enhancement)
    expect([limitsOf(list), round2(list)]).toEqual([[once], { alone: 'pick-limit', beside: 'pick-limit', active: expect.anything() }])
  })
})

// Code Chivalric's Oath, a Deed and a Quality each chosen or rolled on its own as Read Mission Objectives ends, and Heroes
// of Legend's extra Oaths, as VS Data is to record them (vs-data selection.parts). The option names are placeholders.
const DEEDS = ['First Deed', 'Second Deed', 'Third Deed']
const QUALITIES = ['First Quality', 'Second Quality', 'Third Quality']
const oath = {
  choose: 1,
  roll: { count: 1, spends: true, duplicates: 'no-effect' },
  at: [{ at: 'read-mission-objectives' }],
  repeat: 'free',
  lasts: 'until-completed',
  parts: [
    { name: 'Deed', options: DEEDS },
    { name: 'Quality', options: QUALITIES, lasts: 'battle' },
  ],
}
const knights = (heroes: boolean) =>
  catalogueWith(['x.code-chivalric'], heroes ? ['x.heroes-of-legend'] : [], [
    rule('x.code-chivalric', 'Code Chivalric', {
      options: { selection: oath },
      combat: combat({
        choices: [
          ...DEEDS.map((name) => ({ option: name, armyWide: true, conditions: [{ kind: 'option' }], effects: [] })),
          ...QUALITIES.map((name) => ({ ...option(name), armyWide: true })),
        ],
        default: 0,
      }),
    }),
    rule('x.heroes-of-legend', 'Heroes of Legend', {
      options: {
        overrides: [
          {
            rule: ref('x.code-chivalric'),
            selection: {
              ...oath,
              at: [{ at: 'read-mission-objectives' }, { at: 'turn-start', turn: 'own' }],
              repeat: 'once-per-battle',
              stacks: true,
            },
          },
        ],
      },
    }),
  ])
const partsOf = (roll: Record<string, unknown>) => [
  { name: 'Deed', options: DEEDS, choose: 1, roll, lasts: 'until-completed' },
  { name: 'Quality', options: QUALITIES, choose: 1, roll, lasts: 'battle' },
]

it('freezes a pick in parts with each part’s own pick, and the whole in the terms a reader before parts reads', () => {
  const parts = partsOf(oath.roll)
  expect([limitsOf(withFrozenChoiceLimits(fielded, knights(false))), limitsOf(withFrozenChoiceLimits(fielded, knights(true)))]).toEqual([
    [
      {
        rule: 'Code Chivalric',
        ruleRecord: 'ability:x.code-chivalric',
        selection: { choose: 2, at: [{ moment: 'battle-formations' }], repeat: 'free', lasts: 'battle', parts },
      },
    ],
    [
      {
        rule: 'Code Chivalric',
        ruleRecord: 'ability:x.code-chivalric',
        selection: {
          choose: 2,
          at: [{ moment: 'battle-formations' }, { moment: 'turn-start', phase: null, turn: 'your-turn' }],
          repeat: 'once-per-battle',
          lasts: 'battle',
          stacks: true,
          parts,
        },
        selectionFrom: 'Heroes of Legend',
      },
    ],
  ])
})

// Alice's army, going first; until a reader of parts limits each part, the pick authority reads the whole. A bundle from
// before parts strips them, from the facts it is sent as from the list it freezes, and reads the same whole.
const clockAt = (now: BattleMoment): ChoiceClock => ({
  now,
  order: (moment) => ((moment.round - 1) * 2 + (moment.turn === ALICE ? 0 : 1)) * PHASES.length + PHASES.indexOf(moment.phase),
  own: (turn) => turn === ALICE,
})
const oathUse = (name: string, round: number, extra: Pick<ArmyChoiceUse, 'rolled' | 'completed'> = {}): ArmyChoiceUse => ({
  rule: 'Code Chivalric',
  option: name,
  round,
  phase: 'command',
  turn: ALICE,
  ...extra,
})
/** What the authority blocks of each use recorded in turn after the ones before it, by option. */
const blocked = (limit: FrozenChoiceLimit, uses: ArmyChoiceUse[]) =>
  uses.flatMap((use, at) => {
    const block = choiceChangeBlocks(limit, uses.slice(0, at), clockAt({ round: use.round, phase: 'command', turn: ALICE }), {
      removed: [],
      added: [use],
    }).get(use.option)
    return block ? [`${use.option}: ${block}`] : []
  })

it('blocks no legal Oath, to a reader of parts or one before them, which strips them', () => {
  const frozen = (heroes: boolean) => {
    const limit = limitsOf(withFrozenChoiceLimits(fielded, knights(heroes)))![0]!
    const { parts: _parts, ...stripped } = limit.selection!
    return [limit, { ...limit, selection: stripped }]
  }
  // A chosen Deed and a rolled Quality, then the Quality corrected to another in round 2.
  const deed = oathUse(DEEDS[0]!, 1, { rolled: false })
  const quality = oathUse(QUALITIES[0]!, 1, { rolled: true })
  const corrected = (limit: FrozenChoiceLimit) =>
    choiceChangeBlocks(limit, [deed, quality], clockAt({ round: 2, phase: 'command', turn: ALICE }), {
      removed: [quality],
      added: [{ ...quality, option: QUALITIES[1]! }],
    }).size
  // With Heroes of Legend, an extra Oath as each Deed is completed, no option twice, the earlier Qualities staying.
  const extraOaths = [
    oathUse(DEEDS[0]!, 1, { rolled: true, completed: 2 }),
    oathUse(QUALITIES[0]!, 1, { rolled: false }),
    oathUse(DEEDS[1]!, 3, { rolled: false, completed: 4 }),
    oathUse(QUALITIES[1]!, 3, { rolled: true }),
    oathUse(DEEDS[2]!, 5, { rolled: true }),
    oathUse(QUALITIES[2]!, 5, { rolled: true }),
  ]
  expect([
    ...frozen(false).map((limit) => [blocked(limit, [deed, quality]), corrected(limit)]),
    ...frozen(true).map((limit) => [blocked(limit, extraOaths), corrected(limit)]),
  ]).toEqual([
    [[], 0],
    [[], 0],
    [[], 0],
    [[], 0],
  ])
})

it('limits each part of the Oath on its own, one Oath for the battle unless Heroes of Legend opens more', () => {
  const [d1, d2] = DEEDS as [string, string]
  const [q1, q2, q3] = QUALITIES as [string, string, string]
  const limit = (heroes: boolean) => limitsOf(withFrozenChoiceLimits(fielded, knights(heroes)))![0]!
  /** What the authority blocks of `added` recorded after `uses`, at its own moment. */
  const blockOf = (heroes: boolean, uses: ArmyChoiceUse[], added: ArmyChoiceUse) =>
    choiceChangeBlocks(limit(heroes), uses, clockAt({ round: added.round, phase: 'command', turn: ALICE }), {
      removed: [],
      added: [added],
    }).get(added.option) ?? null
  const chosen = { rolled: false }
  const picked = [oathUse(d1, 1, { rolled: true }), oathUse(q1, 1, chosen)]
  const fulfilled = [oathUse(d1, 1, { rolled: true, completed: 2 }), oathUse(q1, 1, chosen)]
  expect({
    'a rolled Deed and a chosen Quality at one moment': [blockOf(false, [], picked[0]!), blockOf(false, [picked[0]!], picked[1]!)],
    'a second Deed or Quality at that moment': [
      blockOf(false, picked, oathUse(d2, 1, chosen)),
      blockOf(false, picked, oathUse(q2, 1, chosen)),
    ],
    'a new Deed or Quality once the Deed is completed, without Heroes of Legend': [
      blockOf(false, fulfilled, oathUse(d2, 3, chosen)),
      blockOf(false, fulfilled, oathUse(q2, 3, chosen)),
    ],
    'an extra Oath before the Deed is completed': [
      blockOf(true, picked, oathUse(d2, 2, chosen)),
      blockOf(true, picked, oathUse(q2, 2, chosen)),
    ],
    'an extra Oath once the Deed is completed': [
      blockOf(true, fulfilled, oathUse(d2, 3, chosen)),
      blockOf(true, fulfilled, oathUse(q2, 3, { rolled: true })),
    ],
    'a Deed or Quality picked before, chosen or rolled': [
      blockOf(true, fulfilled, oathUse(d1, 3, chosen)),
      blockOf(true, fulfilled, oathUse(d1, 3, { rolled: true })),
      blockOf(true, fulfilled, oathUse(q1, 3, chosen)),
    ],
    'a third Quality before the extra Oath’s Deed is completed': [
      blockOf(true, [...fulfilled, oathUse(d2, 3, chosen), oathUse(q2, 3, chosen)], oathUse(q3, 4, chosen)),
    ],
  }).toEqual({
    'a rolled Deed and a chosen Quality at one moment': [null, null],
    'a second Deed or Quality at that moment': ['locked', 'locked'],
    'a new Deed or Quality once the Deed is completed, without Heroes of Legend': ['locked', 'locked'],
    'an extra Oath before the Deed is completed': ['locked', 'locked'],
    'an extra Oath once the Deed is completed': [null, null],
    'a Deed or Quality picked before, chosen or rolled': ['spent', 'spent', 'active'],
    'a third Quality before the extra Oath’s Deed is completed': ['locked'],
  })
})
