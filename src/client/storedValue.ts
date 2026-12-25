import { useSyncExternalStore } from 'react'
import type { z } from 'zod'

const STORED_VALUE_EVENT = 'praetorium-stored-value'
/** Stays readable when browser storage refuses a write. */
const written = new Map<string, string | null>()

const pageOnly = new Set<(key: string) => boolean>()
const keptInPage = (key: string) => [...pageOnly].some((test) => test(key))

/** Never written to browser storage, so a reload forgets them; the returned function forgets them sooner. */
export function keepInPage(test: (key: string) => boolean) {
  pageOnly.add(test)
  return () => {
    for (const key of written.keys()) if (test(key)) written.delete(key)
  }
}

/** For event handlers that need the latest value, including writes earlier in the same handler. */
export function readStoredValue(key: string) {
  if (written.has(key)) return written.get(key) ?? null
  if (keptInPage(key)) return null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Null removes the entry; false only when browser storage refused it, while a `keepInPage` key counts as kept. */
export function writeStoredValue(key: string, value: string | null) {
  written.set(key, value)
  let kept = true
  if (keptInPage(key)) {
    window.dispatchEvent(new CustomEvent(STORED_VALUE_EVENT, { detail: key }))
    return true
  }
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    kept = false
  }
  window.dispatchEvent(new CustomEvent(STORED_VALUE_EVENT, { detail: key }))
  return kept
}

/** In this tab or another. */
export function subscribeStoredValues(changed: () => void) {
  const fromOtherTab = (event: StorageEvent) => {
    if (event.key !== null) written.delete(event.key)
    changed()
  }
  window.addEventListener('storage', fromOtherTab)
  window.addEventListener(STORED_VALUE_EVENT, changed)
  return () => {
    window.removeEventListener('storage', fromOtherTab)
    window.removeEventListener(STORED_VALUE_EVENT, changed)
  }
}

/** Null on the server and while hydrating. */
export function useStoredValue(key: string) {
  return useSyncExternalStore(
    subscribeStoredValues,
    () => readStoredValue(key),
    () => null,
  )
}

/** Null when the value is missing, malformed or of another shape. */
export function parseStored<Schema extends z.ZodType>(schema: Schema, raw: string | null): z.output<Schema> | null {
  if (raw === null) return null
  try {
    const parsed = schema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** Null on the server or when storage refuses to be read. */
export function readSessionValue(key: string) {
  if (typeof window === 'undefined') return null
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

/** Null removes the entry; a refused write only costs the tab that memory. */
export function writeSessionValue(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch {}
}
