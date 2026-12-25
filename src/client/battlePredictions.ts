type Screen = { view: { seq: number } }

/** Screens predicted ahead of the service's answer, with the sequence it last confirmed. */
const predictions = new WeakMap<object, number>()
/** Those the service has since answered otherwise, which the query cache no longer keeps for being ahead (`newestBattleScreen`). */
const retired = new WeakSet<object>()

export const markPrediction = (screen: object, confirmed: number) => void predictions.set(screen, confirmed)
export const isPrediction = (screen: object) => predictions.has(screen)
export function confirmPrediction(screen: object) {
  predictions.delete(screen)
  retired.delete(screen)
}

/**
 * Only the command queue knows its command was refused, dropped or lost; a refetch behind commands still on their way
 * is merely older and must not retire it.
 */
export const retirePrediction = (screen: object) => {
  if (predictions.has(screen)) retired.add(screen)
}
export const isRetired = (screen: object) => retired.has(screen)

/** Commands queue against this sequence while a prediction shows. */
export const confirmedSeq = (screen: Screen) => predictions.get(screen) ?? screen.view.seq
