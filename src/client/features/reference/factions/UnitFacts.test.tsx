import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { UnitFacts } from './UnitFacts'

const cost = (models: string, points: string, detachment: string | null = null) => ({
  models,
  cost: points,
  keyword: null,
  faction: null,
  detachment,
})
const text = (sheet: Parameters<typeof UnitFacts>[0]['sheet']) =>
  renderToStaticMarkup(<UnitFacts sheet={sheet} />)
    .replaceAll(/<[^>]+>/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()

it('shows the smallest size at the price any army pays', () => {
  const costs = [cost('1', '105', 'Veiled Blade Elimination Force'), cost('2', '180'), cost('1', '90')]
  expect(text({ costs, points: null, modelCount: '1–2 models', baseSize: '32mm' })).toBe('1 model 90 pts Base 32mm')
})

it('falls back to what the sheet prints where it has no price list', () => {
  expect(text({ costs: [], points: 55, modelCount: '3 models', baseSize: null })).toBe('3 models 55 pts')
})
