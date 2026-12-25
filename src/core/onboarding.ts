export const onboardingTaskIds = [
  'roster',
  'friend',
  'battle',
  'tournament',
  'reference',
  'community',
  'simulator',
  'roster-tools',
  'group',
  'collection',
  'roster-editor',
  'discover-lists',
  'data-updates',
  'league',
  'leaderboard',
] as const

export type OnboardingTaskId = (typeof onboardingTaskIds)[number]

/** Only a finished walkthrough completes these; every other task is folded from what the player has done. */
export const tourTaskIds = [
  'reference',
  'community',
  'simulator',
  'roster-tools',
  'group',
  'collection',
  'roster-editor',
  'discover-lists',
  'data-updates',
  'league',
  'leaderboard',
] as const

type TourTaskId = (typeof tourTaskIds)[number]

/**
 * A device can still hold a queued completion of a removed tour, so writes accept it and store nothing: refusing it would
 * block every onboarding write queued behind it.
 */
export const retiredTourTaskIds = ['battle-replay'] as const

export const isRetiredTourTask = (task: string) => (retiredTourTaskIds as readonly string[]).includes(task)

const factTaskIds = ['roster', 'friend', 'battle', 'tournament'] as const

export const factTasksFinished = ({ completedTasks }: OnboardingProgress) => factTaskIds.every((task) => completedTasks.includes(task))

export type OnboardingFacts = Record<(typeof factTaskIds)[number], boolean>

/** Storage also holds `skipped` rows, which count for nothing. */
export type StoredOnboarding = { tasks: readonly { task: string; state: 'completed' | 'skipped' }[] }

export type OnboardingProgress = { completedTasks: OnboardingTaskId[] }

export const EMPTY_ONBOARDING_PROGRESS: OnboardingProgress = { completedTasks: [] }

export type OnboardingProgressOperation = { operation: 'complete'; task: TourTaskId | (typeof retiredTourTaskIds)[number] }

export function isTourTask(task: OnboardingTaskId): task is TourTaskId {
  return (tourTaskIds as readonly string[]).includes(task)
}

/** Only tours, which leave no trace elsewhere, are completed by storage; task ids a later release invented are ignored. */
export function onboardingProgress(stored: StoredOnboarding, facts: OnboardingFacts): OnboardingProgress {
  const completed = new Set<OnboardingTaskId>(factTaskIds.filter((task) => facts[task]))
  for (const row of stored.tasks) {
    const task = onboardingTaskIds.find((known) => known === row.task)
    if (task && row.state === 'completed' && isTourTask(task)) completed.add(task)
  }
  return { completedTasks: onboardingTaskIds.filter((task) => completed.has(task)) }
}
