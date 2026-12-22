import { expect, it } from 'vitest'
import { absentDetachmentRule } from './absentAbilities'

it('hides a detachment rule the rules version marks absent under that detachment only, and where another faction prints it', () => {
  const absent = absentDetachmentRule({
    entries: { 'ability:space-marines.ironstorm-spearhead.ironstorm-relic': [] },
    absentDetachmentRules: [['space-marines.ironstorm-spearhead', 'armoured-wrath']],
  })
  expect([
    absent('space-marines', 'ironstorm-spearhead', 'Armoured Wrath'),
    absent('dark-angels', 'ironstorm-spearhead', 'Armoured Wrath'),
    absent('space-marines', 'gladius-task-force', 'Armoured Wrath'),
    absent('space-marines', 'ironstorm-spearhead', 'Armoured Assault'),
  ]).toEqual([true, true, false, false])
})
