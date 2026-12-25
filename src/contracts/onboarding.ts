import type { OnboardingProgress } from '../core/onboarding'

/**
 * Builds that still offered skipping a task crash on an answer without `skippedTasks`, and a saved
 * offline copy keeps its build until a later online visit; remove this once production stops
 * reporting `skippedTasks is not iterable` from those builds.
 */
export const onboardingAnswer = (progress: OnboardingProgress) => ({ ...progress, skippedTasks: [] as [] })
