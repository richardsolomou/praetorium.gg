import { useSyncExternalStore } from 'react'

/*
 * One clock for every reader, ticking each minute while any is mounted; null on the server and while
 * hydrating, as the reader's clock isn't known.
 */
let clock = Date.now()
const ticks = new Set<() => void>()
let ticker: ReturnType<typeof setInterval> | undefined
function onTick(listener: () => void) {
  if (!ticker) {
    clock = Date.now()
    ticker = setInterval(() => {
      clock = Date.now()
      for (const tick of ticks) tick()
    }, 60_000)
  }
  ticks.add(listener)
  return () => {
    ticks.delete(listener)
    if (!ticks.size) {
      clearInterval(ticker)
      ticker = undefined
    }
  }
}
export const useMinuteClock = () =>
  useSyncExternalStore(
    onTick,
    () => clock,
    () => null,
  )
