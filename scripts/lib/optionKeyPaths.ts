import { pathSteps } from '../../src/core/legacyIds'

/**
 * Whether one build can take both keys: never where they take two different options a pick-one choice offers, as an
 * option and another beneath a different option of the same choice. A choice the build does not know is read as holding
 * several, so such keys stay paired.
 */
export function takenTogether(
  one: string,
  other: string,
  choiceOf: (choice: string) => { room: number; options: ReadonlySet<string> } | undefined,
) {
  const theirs = new Map(pathSteps(other))
  return pathSteps(one).every(([choice, step]) => {
    const taken = theirs.get(choice)
    const known = choiceOf(choice)
    return taken === undefined || taken === step || known?.room !== 1 || !known.options.has(step) || !known.options.has(taken)
  })
}
