import { expect, it } from 'vitest'
import { type OnboardingFacts, onboardingProgress, type StoredOnboarding } from './onboarding'

const NOTHING_DONE: OnboardingFacts = { roster: false, friend: false, battle: false, tournament: false }
const NOTHING_STORED: StoredOnboarding = { tasks: [] }

it('completes a task the player has already done', () => {
  const progress = onboardingProgress(NOTHING_STORED, { ...NOTHING_DONE, roster: true })

  expect(progress.completedTasks).toEqual(['roster'])
})

it.each<[string, StoredOnboarding['tasks'][number], string[]]>([
  ['completes a tour nothing else records', { task: 'reference', state: 'completed' }, ['reference']],
  ['does not complete a tour the player skipped', { task: 'reference', state: 'skipped' }, []],
  ['ignores a stored task this release does not know', { task: 'painting', state: 'completed' }, []],
  ['does not complete a task the player has not done because storage says so', { task: 'roster', state: 'completed' }, []],
])('%s', (_, stored, completed) => {
  expect(onboardingProgress({ tasks: [stored] }, NOTHING_DONE).completedTasks).toEqual(completed)
})
