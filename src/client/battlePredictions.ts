type Screen = { view: { seq: number } }

/** Battle screens worked out on this device ahead of the service's answer, with the sequence the service last confirmed. */
const predictions = new WeakMap<object, number>()
/** Those the service has since answered otherwise, which the query cache no longer keeps for being ahead (`newestBattleScreen`). */
const retired = new WeakSet<object>()

export const markPrediction = (screen: Screen, confirmed: number) => void predictions.set(screen, confirmed)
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

/** The sequence the service last confirmed for `screen`, which commands are queued against while a prediction shows. */
export const confirmedSeq = (screen: Screen) => predictions.get(screen) ?? screen.view.seq
