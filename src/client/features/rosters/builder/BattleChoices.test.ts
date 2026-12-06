import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { BattleChoice } from '../../../../core/battleChoices'
import { BattleChoices } from './BattleChoices'

const bladeguard: BattleChoice = {
  rule: { id: 'bladeguard', name: 'Bladeguard', source: 'Unit', scope: 'unit', description: '' },
  options: [
    { label: 'Option 1', name: '+1 to Hit', effects: [{ role: 'attacker', phases: ['melee'], options: { hitModifier: 1 } }] },
    { label: 'Option 2', name: '−1 to be Hit', effects: [{ role: 'defender', phases: ['melee'], options: { hitModifier: -1 } }] },
  ],
  armyWide: false,
  limit: 1,
}

it('shows a pick saved under a numbered option’s label as its named chip, pressed', () => {
  const markup = renderToStaticMarkup(
    createElement(BattleChoices, {
      choices: [bladeguard],
      chosen: { Bladeguard: ['Option 1'] },
      onChoose: () => {},
      rules: [],
      owners: { abilities: [] },
    }),
  )
  expect(markup).toMatch(/aria-label="\+1 to Hit"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*aria-label="\+1 to Hit"/)
  expect(markup).toMatch(/aria-label="−1 to be Hit"[^>]*aria-pressed="false"|aria-pressed="false"[^>]*aria-label="−1 to be Hit"/)
  expect(markup).toMatch(/>\+1 to Hit</)
  expect(markup).not.toMatch(/>Option 1</)
})
