type Path = (string | number)[]
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

type ReplayChange = { path: Path; value: JsonValue } | { path: Path; remove: true } | { path: Path; length: number }

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function changesBetween(before: unknown, after: unknown, path: Path, changes: ReplayChange[]): void {
  if (Object.is(before, after)) return
  if (Array.isArray(before) && Array.isArray(after)) {
    for (let index = 0; index < Math.min(before.length, after.length); index++) {
      changesBetween(before[index], after[index], [...path, index], changes)
    }
    for (let index = before.length; index < after.length; index++)
      changes.push({ path: [...path, index], value: after[index] as JsonValue })
    if (after.length < before.length) changes.push({ path, length: after.length })
    return
  }
  if (record(before) && record(after)) {
    for (const key of Object.keys(before)) if (!Object.hasOwn(after, key)) changes.push({ path: [...path, key], remove: true })
    for (const key of Object.keys(after)) {
      if (Object.hasOwn(before, key)) changesBetween(before[key], after[key], [...path, key], changes)
      else changes.push({ path: [...path, key], value: after[key] as JsonValue })
    }
    return
  }
  changes.push({ path, value: after as JsonValue })
}

/**
 * `value` as JSON carries it, holding nothing of `value` itself. Every part that reads the same in `like`, an earlier copy,
 * is that copy's own, and `changesBetween` passes over what the two share. Most of a frame is as the frame before left it, so
 * an object is built only once a part of it differs: a server that has loaded the catalogue has built plain objects from
 * so many first keys that V8 makes any further one built key by key a slow dictionary.
 */
function jsonCopy(value: unknown, like: unknown): JsonValue | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value + 0 : null
  if (value === null || typeof value !== 'object') return value as string | boolean | null | undefined
  return Array.isArray(value) ? arrayCopy(value, like) : recordCopy(value as Record<string, unknown>, like)
}

function arrayCopy(value: readonly unknown[], like: unknown): JsonValue[] {
  const before = Array.isArray(like) ? (like as JsonValue[]) : undefined
  let copy: JsonValue[] | undefined = before?.length === value.length ? undefined : []
  for (let at = 0; at < value.length; at++) {
    const item = jsonCopy(value[at], before?.[at]) ?? null
    if (!copy && item !== before![at]) copy = before!.slice(0, at)
    copy?.push(item)
  }
  return copy ?? before!
}

function recordCopy(value: Record<string, unknown>, like: unknown): JsonValue {
  const before = record(like) ? (like as { [key: string]: JsonValue }) : undefined
  const held = before ? Object.keys(before) : []
  const parts: [string, JsonValue][] = []
  let shared = before !== undefined
  for (const key of Object.keys(value)) {
    const part = jsonCopy(value[key], before?.[key])
    if (part === undefined) continue
    // The same keys in another order are a copy of their own, as the order is part of what is sent.
    shared &&= held[parts.length] === key && part === before![key]
    parts.push([key, part])
  }
  return shared && parts.length === held.length ? before! : Object.fromEntries(parts)
}

/** A frame as it is sent: a copy that later changes to what it was drawn from leave as it is. */
export type SentFrame<T> = { readonly [sentAs]: T }
declare const sentAs: unique symbol
/** `previous` is any frame of the same battle already copied, whose unchanged parts the new one shares. */
export const sentFrame = <T>(drawn: T, previous?: SentFrame<T>) => jsonCopy(drawn, previous) as unknown as SentFrame<T>

export function compactReplayFrames<T>(frames: readonly T[]): { first: T; deltas: ReplayChange[][] } {
  let previous: SentFrame<T> | undefined
  return compactSentFrames(frames.map((frame) => (previous = sentFrame(frame, previous))))
}

export function compactSentFrames<T>(frames: readonly SentFrame<T>[]): { first: T; deltas: ReplayChange[][] } {
  if (!frames.length) throw new Error('a replay batch needs a frame')
  const normalized = frames as readonly unknown[] as readonly JsonValue[]
  const deltas: ReplayChange[][] = []
  for (let index = 1; index < normalized.length; index++) {
    const changes: ReplayChange[] = []
    changesBetween(normalized[index - 1], normalized[index], [], changes)
    deltas.push(changes)
  }
  return { first: normalized[0]! as T, deltas }
}

export function expandReplayFrames<T>(first: T, deltas: readonly (readonly ReplayChange[])[]): T[] {
  const frames = [first]
  for (const changes of deltas) {
    let frame: unknown = structuredClone(frames.at(-1))
    for (const change of changes) {
      if (!change.path.length) {
        if (!('value' in change)) throw new Error('invalid replay frame change')
        frame = change.value
        continue
      }
      let parent = frame as Record<string | number, unknown>
      for (const key of change.path.slice(0, -1)) parent = parent[key] as Record<string | number, unknown>
      const key = change.path.at(-1)!
      if ('remove' in change) delete parent[key]
      else if ('length' in change) (parent[key] as unknown[]).length = change.length
      else Object.defineProperty(parent, key, { value: change.value, writable: true, enumerable: true, configurable: true })
    }
    frames.push(frame as T)
  }
  return frames
}
