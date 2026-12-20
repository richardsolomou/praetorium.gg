import { expect, it } from 'vitest'
import type { MissionAward } from '../../missionText'
import { askFinalApart, savedAnswers, sheetAnswers } from './sheetCards'

const award = (vp: number, timing: MissionAward['trigger']['timing']): MissionAward => ({
  vp,
  per: null,
  mode: null,
  max: null,
  group: null,
  criteria: null,
  trigger: { timing, phase: null, playerTurn: 'your-turn', roundMin: null, roundMax: null },
})
const primary = {
  key: 'punishment',
  name: 'Punishment',
  category: 'primary' as const,
  awards: [award(4, 'end-of-turn'), award(5, 'end-of-turn'), award(8, 'end-of-battle')],
  awardIndexes: [2, 4, 5],
}
const sheet = askFinalApart([primary])

// Phones at one battle can run clients from before and after the split, and they share one draft.
it('reads and saves a split primary in the unsplit draft shape', () => {
  expect(sheetAnswers(sheet, { punishment: [1, 1, 0] })).toEqual({ punishment: [1, 1] })
  expect(sheetAnswers(sheet, { punishment: [1, 0, 1] })).toEqual({ punishment: [1, 0], 'punishment:end-of-battle': [1] })
  expect(savedAnswers(sheet, { punishment: [1, 0], 'punishment:end-of-battle': [1] })).toEqual({
    punishment: [1, 0, 1],
    'punishment:end-of-battle': [1],
  })
})

it('leaves the round unanswered when only the end-of-battle card is pressed', () => {
  const saved = savedAnswers(sheet, { 'punishment:end-of-battle': [1] })
  expect(saved).toEqual({ 'punishment:end-of-battle': [1] })
  expect(sheetAnswers(sheet, saved)).toEqual({ 'punishment:end-of-battle': [1] })
})
