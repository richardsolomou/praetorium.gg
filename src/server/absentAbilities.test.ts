import { expect, it } from 'vitest'
import { absentDetachmentRuleKeys } from './absentAbilities'

it('hides a detachment rule the rules version marks absent under that detachment only, and where another faction prints it', () => {
  const absent = absentDetachmentRuleKeys({
    entries: { 'ability:space-marines.ironstorm-spearhead.ironstorm-relic': [] },
    absentDetachmentRules: [['space-marines.ironstorm-spearhead', 'armoured-wrath']],
  })
  expect([
    absent('space-marines', 'ironstorm-spearhead'),
    absent('dark-angels', 'ironstorm-spearhead'),
    absent('space-marines', 'gladius-task-force'),
  ]).toEqual([new Set(['armoured-wrath']), new Set(['armoured-wrath']), new Set()])
})
