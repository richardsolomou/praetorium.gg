import type { QueryClient } from '@tanstack/react-query'
import { createMiddleware } from '@tanstack/react-start'

let held = 0

/** For writes that do not run through React Query mutations. */
export function holdingReload<T>(write: Promise<T>): Promise<T> {
  held++
  return write.finally(() => held--)
}

const battleCommands = new Map<string, Promise<unknown>>()

/** `battleCommandsSettled` waits for this battle's commands to finish. */
export function sendingBattleCommands<T>(token: string, write: Promise<T>): Promise<T> {
  const holding = holdingReload(write)
  const settled = holding.then(
    () => {},
    () => {},
  )
  // A page left inside the app keeps sending, so a battle opened again can drain twice at once and has settled only when both have.
  const all = Promise.all([battleCommands.get(token), settled]).then(() => {})
  battleCommands.set(token, all)
  void all.then(() => {
    if (battleCommands.get(token) === all) battleCommands.delete(token)
  })
  return holding
}

export const battleCommandsSettled = (token: string) => battleCommands.get(token)

export const battleCommandsPending = () => battleCommands.size > 0

/** Whether a reload now could drop a change not finished sending or saving. */
export const writesPending = (client: QueryClient) => held > 0 || client.isMutating() > 0

export const pendingWriteMiddleware = createMiddleware({ type: 'function' }).client(({ method, next }) =>
  method === 'POST' ? holdingReload(next()) : next(),
)
