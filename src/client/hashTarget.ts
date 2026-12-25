import { useEffect } from 'react'

type Element<T> = { tagName: string; open?: boolean; parentElement: T | null }

/**
 * `closed` holds every closed `<details>` from the target outwards, itself included, that must open before it can be
 * seen.
 */
export function hashTarget<T extends Element<T>>(hash: string, byId: (id: string) => T | null): { target: T; closed: T[] } | null {
  const raw = hash.replace(/^#/, '')
  if (!raw) return null
  let id: string
  try {
    id = decodeURIComponent(raw)
  } catch {
    return null
  }
  const target = byId(id)
  if (!target) return null
  const closed: T[] = []
  for (let node: T | null = target; node; node = node.parentElement) {
    if (node.tagName === 'DETAILS' && !node.open) closed.push(node)
  }
  return { target, closed }
}

/** A browser may or may not open a closed `<details>` for a fragment by itself. */
export function revealHashTarget(hash: string) {
  const found = hashTarget<HTMLElement>(hash, (id) => document.getElementById(id))
  if (!found) return
  for (const details of found.closed) if (details instanceof HTMLDetailsElement) details.open = true
  found.target.scrollIntoView({ block: 'start' })
}

export function useOpenHashTarget() {
  useEffect(() => {
    const reveal = () => revealHashTarget(window.location.hash)
    reveal()
    window.addEventListener('hashchange', reveal)
    return () => window.removeEventListener('hashchange', reveal)
  }, [])
}
