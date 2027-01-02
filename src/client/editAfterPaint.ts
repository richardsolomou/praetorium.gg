import { flushSync } from 'react-dom'
import { afterPaint } from './afterPaint'

let waiting: (() => void) | undefined

function makeNow() {
  const edit = waiting
  waiting = undefined
  if (edit) flushSync(edit)
}

/**
 * Makes an edit once the press that asked for it is painted, since redrawing what the edit changes is slow. Whatever the
 * player does next makes it first, so nothing they press, and no save as they leave, reads the page without it.
 */
export function editAfterPaint(edit: () => void) {
  makeNow()
  waiting = edit
  void afterPaint().then(() => waiting === edit && makeNow())
}

if (typeof window !== 'undefined')
  for (const type of ['pointerdown', 'click', 'keydown', 'popstate', 'visibilitychange', 'pagehide'])
    window.addEventListener(type, makeNow, { capture: true })
