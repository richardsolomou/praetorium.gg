import { createContext, Script } from 'node:vm'

const run = new Script('work()')

/**
 * Stops the work wherever it happens to be, a backtracking pattern included, so only work with nothing to leave
 * half-written belongs here.
 */
export function withinTime<T>(ms: number, work: () => T): T {
  return run.runInContext(createContext({ work }), { timeout: ms }) as T
}
