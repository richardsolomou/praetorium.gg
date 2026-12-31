import { describe, expect, it } from 'vitest'
import { ALICE, builtRoster, log } from '../src/core/battle.fixtures'
import { NO_READING } from '../src/core/combatReading'
import { combatRuleChoices, type CombatRule } from '../src/core/combatRules'
import type { FrozenCombat } from '../src/core/commands'
import { textToken } from '../src/core/sourceText'
import { printedTransport } from '../src/core/storedTransportText'
import { auditStoredRules, storedRuleLines } from './storedRulesAudit'

const rule: CombatRule = {
  id: 'rule',
  name: 'Training drill',
  source: 'Test squad',
  scope: 'unit',
  description: 'Each time a model in this unit makes an attack, add 1 to the Hit roll.',
}
const token = textToken({ file: 'aaaaaaaa', transform: 'prose', hash: 'bbbbbbbbbbbbbbbb' })
const capacity = 'This model has a transport capacity of 6 INFANTRY models.'

const attach = (frozen?: FrozenCombat, transportRule?: string, typed = false) => {
  const command = builtRoster('Training list', ['Test squad'])
  command.roster.built.picks = [{ entryId: 'test-squad' }]
  Object.assign(command.roster.built.units[0]!, {
    transport: true,
    transportRule,
    ...(typed ? { transportCapacity: printedTransport(capacity) } : {}),
  })
  return { ...command, roster: { ...command.roster, frozenCombat: frozen } }
}

const projection = (rules: CombatRule[], companions: { rules: CombatRule[] }[] = []) => JSON.stringify({ rules, companions })
const freeze = (...rules: CombatRule[]): FrozenCombat => ({ units: { '0:0': projection(rules) }, table: [] })
const battleRow = (command: ReturnType<typeof attach>, cached: FrozenCombat | null = null) =>
  JSON.stringify(['battle', JSON.stringify(command), cached && JSON.stringify(cached)])
const audit = (...rows: string[]) => auditStoredRules([...rows, JSON.stringify('end')])
const expected = (combat: string, transport: string) => `storedCombatProse: ${combat}\nstoredTransportText: ${transport}`

describe('stored rules audit', () => {
  it('finds prose in an old attachment even after the army is replaced', async () => {
    const history = log([ALICE, attach(freeze(rule))], [ALICE, attach(freeze({ ...rule, reading: NO_READING }))])
    const rows = history.map(({ command }) => JSON.stringify(['battle', JSON.stringify(command), null]))
    expect(await audit(...rows)).toBe(expected('needed', 'not needed'))
  })

  it('finds prose in an interned companion in a cached casualty variant and in a split variant', async () => {
    const cached = {
      units: { '0:0': projection([]), '0:0,1': JSON.stringify({ $: 2 }) },
      table: [JSON.stringify(rule), JSON.stringify([{ $: 0 }]), JSON.stringify({ rules: [], companions: [{ rules: { $: 1 } }] })],
    }
    expect(await audit(battleRow(attach(), cached))).toBe(expected('needed', 'not needed'))
    const split = { units: { '0:0': projection([]), '0:apart': projection([rule]) }, table: [] }
    expect(await audit(battleRow(attach(split)))).toBe(expected('needed', 'not needed'))
  })

  it('ignores a shadowed cache, unreachable table entries, tokens, blanks and typed combat readings', async () => {
    const inline = freeze({ ...rule, description: `**Effect:** ${token}` }, { ...rule, description: ' ' }, { ...rule, reading: NO_READING })
    inline.table.push(JSON.stringify(rule))
    inline.units['0:apart'] = projection([rule])
    inline.unavailable = ['0:apart']
    expect(await audit(battleRow(attach(inline), freeze(rule)))).toBe(expected('not needed', 'not needed'))
  })

  it('finds prose in a rule with a token in a different section', async () => {
    const mixed = { ...rule, description: `**When:** ${token}\n\n**Effect:** ${rule.description}` }
    expect(combatRuleChoices(mixed).some(({ effects }) => effects.some(({ options }) => options?.hitModifier === 1))).toBe(true)
    expect(await audit(battleRow(attach(freeze(mixed))))).toBe(expected('needed', 'not needed'))
  })

  it('does not count a stale combat freeze on a sealed roster that would be rebuilt when fielded', async () => {
    expect(await audit(JSON.stringify(['sealed', JSON.stringify(attach(freeze(rule)).roster)]))).toBe(expected('not needed', 'not needed'))
  })

  it.each([
    capacity,
    'This model has a transport capacity of 1 INFANTRY unit.',
    `${capacity} If this model is equipped with a shield, it has a transport capacity of 4 INFANTRY models instead.`,
    'This model has a transport capacity of 6 INFANTRY models and 1 WALKER model.',
  ])('finds text-only transport capacities in a battle or sealed list', async (transportRule) => {
    const command = attach(undefined, transportRule)
    expect(await audit(battleRow(command))).toBe(expected('not needed', 'needed'))
    expect(await audit(JSON.stringify(['sealed', JSON.stringify(command.roster)]))).toBe(expected('not needed', 'needed'))
  })

  it('ignores typed, absent, tokenized and unrecognized transport text', async () => {
    expect(
      await audit(
        battleRow(attach(undefined, capacity, true)),
        battleRow(attach()),
        battleRow(attach(undefined, token)),
        battleRow(attach(undefined, 'See the transport rules.')),
      ),
    ).toBe(expected('not needed', 'not needed'))
  })

  it('fails an incomplete input even after finding both dependencies', async () => {
    await expect(auditStoredRules([battleRow(attach(freeze(rule), capacity))])).rejects.toThrow('Incomplete')
  })

  it('skips commands and sealed rosters the app cannot read', async () => {
    const command = attach(freeze(rule), capacity)
    command.roster.built.limit = -1
    const sealed = JSON.stringify(['sealed', JSON.stringify(command.roster)])
    const note = JSON.stringify(['battle', JSON.stringify({ kind: 'add-note', text: 'attach-roster' }), null])
    expect(await audit(battleRow(command), sealed, note)).toBe(expected('not needed', 'not needed'))
  })

  it('preserves separators inside JSON when reading rows split across chunks', async () => {
    const command = attach(undefined, capacity)
    command.roster.text = 'Test\u2028squad\u2029'
    const input = `${battleRow(command)}\n"end"\n`
    expect(await auditStoredRules(storedRuleLines([input.slice(0, 40), input.slice(40)]))).toBe(expected('not needed', 'needed'))
  })
})
