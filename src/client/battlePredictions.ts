type Screen = { view: { seq: number } }
/** Shows the taps of a prediction that still wait on the service on top of a newer screen of its own; undefined where none can be. */
type Replay = (confirmed: unknown) => object | undefined

/** Battle screens worked out on this device ahead of the service's answer, with the sequence the service last confirmed. */
const predictions = new WeakMap<object, { confirmed: number; replay: Replay }>()
/** Those the service has since answered otherwise, which the query cache no longer keeps for being ahead (`newestBattleScreen`). */
const retired = new WeakSet<object>()

export function markPrediction(screen: object, confirmed: number, replay: Replay) {
  predictions.set(screen, { confirmed, replay })
  // A replay that comes out the same is the same object in the query cache, retired as the one before it.
  retired.delete(screen)
}
export const isPrediction = (screen: object) => predictions.has(screen)
/** Says that the service's own screen matches this one, so it is a prediction no longer. */
export function confirmPrediction(screen: object) {
  predictions.delete(screen)
  retired.delete(screen)
}

/**
 * Lets the service's screen take the place of a prediction, though it is at a lower sequence: the command it showed was
 * refused, dropped or lost. Only the command queue knows that. A refetch behind commands still on their way is older than
 * what they show, and leaves it.
 */
export const retirePrediction = (screen: object) => {
  if (predictions.has(screen)) retired.add(screen)
}
export const isRetired = (screen: object) => retired.has(screen)

/** What to show for `confirmed`, a refetch that has caught up with `screen`, where taps `screen` shows still wait on the service. */
export const replayedOn = (screen: object, confirmed: unknown) =>
  retired.has(screen) ? undefined : predictions.get(screen)?.replay(confirmed)

/** The sequence the service last confirmed for `screen`, which commands are queued against while a prediction shows. */
export const confirmedSeq = (screen: Screen) => predictions.get(screen)?.confirmed ?? screen.view.seq
