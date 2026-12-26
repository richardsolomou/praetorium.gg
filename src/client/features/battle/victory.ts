import { readSessionValue, writeSessionValue } from '../../storedValue'
import { prefersReducedMotion } from '../../useMediaQuery'

const CELEBRATED_KEY = 'praetorium.celebrated-battles'

/** Fallbacks for a canvas that has to paint before the stylesheet has been read. */
const SIDE_COLOURS = ['#f57a7a', '#5fc8ea']

function tintColours(side: number) {
  const styles = getComputedStyle(document.documentElement)
  const named = ['--color-side-a', '--color-side-b', '--color-parchment'].map((name) => styles.getPropertyValue(name).trim())
  const found = named.filter(Boolean)
  return found.length ? [found[side] ?? found[0]!, ...found] : SIDE_COLOURS
}

function celebrated(token: string) {
  try {
    const seen = new Set(JSON.parse(readSessionValue(CELEBRATED_KEY) ?? '[]') as string[])
    if (seen.has(token)) return true
    seen.add(token)
    writeSessionValue(CELEBRATED_KEY, JSON.stringify([...seen]))
    return false
  } catch {
    // An unreadable entry only risks celebrating the same win twice, which is not a failure.
    return false
  }
}

/**
 * Loaded on demand to stay out of the shared bundle, and drawn on a canvas of ours, as the library's own
 * animates inside a blob worker the site's script policy refuses.
 */
export async function celebrateVictory(token: string, side: number) {
  if (typeof window === 'undefined') return
  if (prefersReducedMotion()) return
  if (celebrated(token)) return
  const { default: confetti } = await import('canvas-confetti')
  const canvas = document.createElement('canvas')
  canvas.dataset.victory = 'confetti'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:60'
  document.body.append(canvas)
  const fire = confetti.create(canvas, { resize: true, useWorker: false })
  const colors = tintColours(side)
  // From the bottom corners, so the score in the middle stays readable underneath.
  await Promise.all(
    [
      [0.1, 60],
      [0.9, 120],
    ].map(([at, angle]) =>
      // `create` answers with null when the browser cannot animate, which `Promise.all` is not asked to hold.
      Promise.resolve(
        fire({
          particleCount: 110,
          spread: 75,
          angle,
          startVelocity: 55,
          ticks: 220,
          origin: { x: at, y: 0.95 },
          colors,
          disableForReducedMotion: true,
        }),
      ),
    ),
  )
  canvas.remove()
}
