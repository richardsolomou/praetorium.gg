import { globalSingleton } from '../lib/globalSingleton'

// Shared through the process, because the runtime monitor and the request handlers are bundled apart.
const running = () => globalSingleton('praetorium.work-in-flight', () => new Map<string, number>())

/** Runs work under a name that `workInFlight` reports until it settles. */
export async function trackWork<T>(name: string, work: () => Promise<T>): Promise<T> {
  const counts = running()
  counts.set(name, (counts.get(name) ?? 0) + 1)
  try {
    return await work()
  } finally {
    const left = (counts.get(name) ?? 1) - 1
    if (left) counts.set(name, left)
    else counts.delete(name)
  }
}

/** The names of the work running now, so a stalled event loop can say what it was busy with. */
export const workInFlight = () => [...running().keys()].sort()
