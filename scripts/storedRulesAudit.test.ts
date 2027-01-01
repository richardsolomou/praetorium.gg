import { describe, expect, it } from 'vitest'
import { ALICE, builtRoster, log } from '../src/core/battle.fixtures'
import { textToken } from '../src/core/sourceText'
import { printedTransport } from '../src/core/storedTransportText'
import { auditStoredRules, storedRuleLines } from './storedRulesAudit'

const token = textToken({ file: 'aaaaaaaa', transform: 'prose', hash: 'bbbbbbbbbbbbbbbb' })
const capacity = 'This model has a transport capacity of 6 INFANTRY models.'

const attach = (transportRule?: string, typed = false) => {
  const command = builtRoster('Training list', ['Test squad'])
  command.roster.built.picks = [{ entryId: 'test-squad' }]
  Object.assign(command.roster.built.units[0]!, {
    transport: true,
    transportRule,
    ...(typed ? { transportCapacity: printedTransport(capacity) } : {}),
  })
  return command
}

const battleRow = (command: ReturnType<typeof attach>) => JSON.stringify(['battle', JSON.stringify(command)])
const audit = (...rows: string[]) => auditStoredRules([...rows, JSON.stringify('end')])

describe('stored transport audit', () => {
  it('finds an old transport even after its army is replaced', async () => {
    const history = log([ALICE, attach(capacity)], [ALICE, attach()])
    const rows = history.map(({ command }) => JSON.stringify(['battle', JSON.stringify(command)]))
    expect(await audit(...rows)).toBe('storedTransportText: needed')
  })

  it.each([
    capacity,
    'This model has a transport capacity of 1 INFANTRY unit.',
    `${capacity} If this model is equipped with a shield, it has a transport capacity of 4 INFANTRY models instead.`,
    'This model has a transport capacity of 6 INFANTRY models and 1 WALKER model.',
  ])('finds text-only transport capacities in a battle or sealed list', async (transportRule) => {
    const command = attach(transportRule)
    expect(await audit(battleRow(command))).toBe('storedTransportText: needed')
    expect(await audit(JSON.stringify(['sealed', JSON.stringify(command.roster)]))).toBe('storedTransportText: needed')
  })

  it('ignores typed, absent, tokenized and unrecognized transport text', async () => {
    expect(
      await audit(
        battleRow(attach(capacity, true)),
        battleRow(attach()),
        battleRow(attach(token)),
        battleRow(attach('See the transport rules.')),
      ),
    ).toBe('storedTransportText: not needed')
  })

  it('fails an incomplete input even after finding a text-only capacity', async () => {
    await expect(auditStoredRules([battleRow(attach(capacity))])).rejects.toThrow('Incomplete')
  })

  it('skips commands and sealed rosters the app cannot read', async () => {
    const command = attach(capacity)
    command.roster.built.limit = -1
    const sealed = JSON.stringify(['sealed', JSON.stringify(command.roster)])
    const note = JSON.stringify(['battle', JSON.stringify({ kind: 'add-note', text: 'attach-roster' })])
    expect(await audit(battleRow(command), sealed, note)).toBe('storedTransportText: not needed')
  })

  it('preserves separators inside JSON when reading rows split across chunks', async () => {
    const command = attach(capacity)
    command.roster.text = 'Test\u2028squad\u2029'
    const input = `${battleRow(command)}\n"end"\n`
    expect(await auditStoredRules(storedRuleLines([input.slice(0, 40), input.slice(40)]))).toBe('storedTransportText: needed')
  })
})
