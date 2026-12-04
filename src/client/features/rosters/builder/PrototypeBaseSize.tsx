/**
 * PROTOTYPE, throw away: three places the roster editor could show a unit's base size,
 * switched with `?variant=A|B|C` and a floating bar. Not for main.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { VsDataBaseSize, VsDataSingleBase, VsDataUnit } from '../../../../shared/vsData'
import { sameWargear } from '../../../../core/wargearNames'
import { loadoutFixedCount, loadoutRowCount, modelCount, type LoadoutUnit } from './loadoutModel'

const VARIANTS = [
  { key: 'A', name: 'Footer line under keywords' },
  { key: 'B', name: 'Tooltip with this loadout’s bases' },
  { key: 'C', name: 'Cell in the stat line' },
] as const
type Variant = (typeof VARIANTS)[number]['key']

const listeners = new Set<() => void>()
let baseSize: string | null = null
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}
const notify = () => listeners.forEach((listener) => listener())

function readVariant(): Variant {
  if (typeof window === 'undefined') return 'A'
  const found = new URLSearchParams(window.location.search).get('variant')
  return VARIANTS.some((each) => each.key === found) ? (found as Variant) : 'A'
}

export function useBaseSizeVariant(): Variant {
  return useSyncExternalStore(subscribe, readVariant, () => 'A')
}

/** The shown unit's base size, published by whichever pane has its datasheet. */
export function usePublishBaseSize(value: string | null | undefined, skip = false) {
  useEffect(() => {
    if (skip) return
    baseSize = value ?? null
    notify()
  }, [value, skip])
}

/** One kind of base this loadout needs: how many, its shape and size, and the models or wargear that take it. */
export type BaseNeed = { count: number | null; sizes: Plain[]; who: string | null }
type Plain = Exclude<VsDataSingleBase, { alternatives: unknown }>
let needs: BaseNeed[] | null = null

const plains = (size: VsDataSingleBase): Plain[] => (typeof size === 'object' && 'alternatives' in size ? size.alternatives : [size])
const key = (name: string) => name.toLowerCase().replace(/s$/, '')
/** A loadout kind is the model a base names, or that model with some wargear, as "Jakhal w/ mauler chainblade". */
const sameModel = (named: string, kind: string) =>
  key(named) === key(kind) || new RegExp(`^${named.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s? (w/|with) `, 'i').test(kind)

/**
 * The bases the unit as loaded out needs, from VS Data's sizes and the loadout's model and wargear counts: a model
 * kind counts its models, wargear counts the models holding it, and whatever is left takes the unit's own size.
 */
export function baseNeeds(bases: VsDataUnit['bases'], unit: LoadoutUnit | null): BaseNeed[] | null {
  if (!bases?.length || !unit || bases.some((base) => base.size === null)) return null
  const kinds = unit.models.map((model) => ({ model, count: modelCount(model, unit.choices) }))
  const total = kinds.length ? kinds.reduce((sum, kind) => sum + kind.count, 0) : unit.size.models
  const holding = (name: string) =>
    kinds.reduce((sum, { model }) => {
      const fixed = model.fixed.filter((piece) => sameWargear(piece.name, name))
      const rows = model.rows.filter((row) => (row.pieces ?? [row.name]).some((piece) => sameWargear(piece, name)))
      return (
        sum +
        fixed.reduce((n, piece) => n + loadoutFixedCount(model, piece, unit.choices), 0) +
        rows.reduce((n, row) => n + loadoutRowCount(row, unit.choices), 0)
      )
    }, 0)
  const claimed = new Set<(typeof kinds)[number]>()
  // The models a line names, as this loadout has them: the kinds called so, then kinds that are the same model with
  // other wargear ("Deathwatch Veteran w/ carbine" for "Deathwatch Veteran with Stalker Bolt Rifle, …").
  const called = (names: readonly string[]) => {
    const found = kinds.filter(
      (kind) => !claimed.has(kind) && names.some((name) => sameModel(name, kind.model.name) || head(name) === head(kind.model.name)),
    )
    found.forEach((kind) => claimed.add(kind))
    return found
  }
  type Line = { names: string[] | null; size: VsDataBaseSize }
  const lines: Line[] = []
  const flatten = (size: VsDataBaseSize, names: string[] | null) => {
    if (typeof size === 'object' && 'byModel' in size) size.byModel.forEach((part) => flatten(part.size, part.models))
    else lines.push({ names, size })
  }
  bases.forEach((base) => flatten(base.size!, base.models ?? null))

  const out: BaseNeed[] = []
  const counted = lines.map((line) => {
    if (!line.names) return { line, count: null as number | null, who: null as string | null }
    const found = called(line.names)
    if (found.length) return { line, count: found.reduce((sum, kind) => sum + kind.count, 0), who: whoOf(found) }
    // A loadout that keeps no model apart counts what the line names: one of each, as three E-COGs are three.
    return { line, count: kinds.length ? null : line.names.length, who: whoOfNames(line.names) }
  })
  // A line naming nobody, or the one line left with no count, takes the models no other line did.
  const known = counted.reduce((sum, each) => sum + (each.count ?? 0), 0)
  const open = counted.filter((each) => each.count === null)
  if (open.length === 1) open[0]!.count = total - known
  else if (!open.length && !kinds.length && counted.length > 1) {
    // Nothing tells the loadout's models apart, so the last line named takes whoever is left: Squighog Boyz name one
    // Nob and one Boy, and the unit's other models are Boys.
    const last = counted.at(-1)!
    last.count = total - (known - last.count!)
  }

  for (const { line, count, who } of counted) {
    const size = line.size
    if (typeof size === 'object' && 'withWargear' in size) {
      let left = count
      const parts: BaseNeed[] = []
      for (const part of size.withWargear) {
        const held = part.wargear.reduce((sum, name) => sum + holding(name), 0)
        if (left !== null) left -= held
        if (held) parts.push({ count: held, sizes: plains(part.size), who: part.wargear.join(', ') })
      }
      out.push({ count: left, sizes: plains(size.size), who: who ?? (parts.length ? 'Everyone else' : null) }, ...parts)
    } else out.push({ count, sizes: plains(size as VsDataSingleBase), who })
  }
  // Rows of the same size read as one, so Boyz and their Nob are one row of ten.
  const merged: BaseNeed[] = []
  for (const need of out.filter((each) => each.count !== 0)) {
    const same = merged.find((each) => JSON.stringify(each.sizes) === JSON.stringify(need.sizes))
    if (!same) merged.push({ ...need })
    else {
      same.count = same.count === null || need.count === null ? null : same.count + need.count
      same.who = [same.who, need.who].filter(Boolean).join(', ') || null
    }
  }
  return merged
}

/** A model's name without the wargear a loadout or the base data tells it apart by. */
const head = (name: string) => key(name.split(/ (?:w\/|with) /i)[0]!)

/** The kinds a line covers, by their models' own names and how many: "Kill Team Sergeant, Deathwatch Veteran ×3". */
function whoOf(found: { model: { name: string }; count: number }[]) {
  const byName = new Map<string, number>()
  for (const kind of found) {
    const name = kind.model.name.split(/ (?:w\/|with) /i)[0]!
    byName.set(name, (byName.get(name) ?? 0) + kind.count)
  }
  return [...byName].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ')
}

function whoOfNames(names: readonly string[]) {
  const byName = new Map<string, number>()
  for (const name of names) byName.set(name, (byName.get(name) ?? 0) + 1)
  return [...byName].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ')
}

export function usePublishBaseNeeds(value: BaseNeed[] | null) {
  useEffect(() => {
    needs = value
    notify()
  }, [value])
}

const useBaseNeeds = () =>
  useSyncExternalStore(
    subscribe,
    () => needs,
    () => null,
  )

/** The flying bases VS Data names by kind, at the diameters `baseSizeText` prints for them. */
const FLYING = { large: 60, small: 32 } as const

/** A base as round or oval millimetres, with whether it flies, so a named flying base reads as its size too. */
function footprint(size: Plain): { w: number; h: number; flying: boolean; about: boolean; kind?: string } | null {
  if (typeof size !== 'object') return null
  if ('flyingBase' in size) return { w: FLYING[size.flyingBase], h: FLYING[size.flyingBase], flying: true, about: false, kind: size.flyingBase }
  const [w, h] = 'diameter' in size ? [size.diameter, size.diameter] : [size.length, size.width]
  return { w, h, flying: Boolean(size.flying), about: Boolean(size.approximate) }
}

/** "32mm", "60×35.5mm" and what kind of base it is, as "oval" or "small flying base". */
function plainLabel(size: Plain) {
  if (size === 'hull') return { main: 'Hull', note: null }
  if (size === 'unique') return { main: 'Unique', note: null }
  const at = footprint(size)!
  const main = `${at.about ? '~' : ''}${at.w === at.h ? `${at.w}mm` : `${at.w}×${at.h}mm`}`
  const note = [at.w !== at.h ? 'oval' : null, at.flying ? (at.kind ? `${at.kind} flying base` : 'flying base') : null].filter(Boolean).join(' ')
  return { main, note: note || null }
}

/** A small drawing of the base's footprint, round or oval, at a size that grows with it. */
function BaseShape({ size, largest }: { size: Plain; largest: number }) {
  const box = 22
  const at = footprint(size)
  if (!at) return <span className="inline-block size-[22px] shrink-0 rounded-sm border border-dashed border-faint" aria-hidden />
  // To scale against the largest base in the list, so a 25mm and a 40mm look different.
  const scale = (mm: number) => Math.max(7, (mm / largest) * box)
  return (
    <svg width={box} height={box} viewBox={`0 0 ${box} ${box}`} className="shrink-0" aria-hidden>
      <ellipse
        cx={box / 2}
        cy={box / 2}
        rx={scale(at.w) / 2 - 0.5}
        ry={scale(at.h) / 2 - 0.5}
        className="fill-parchment/15 stroke-parchment/70"
        strokeWidth={1}
        strokeDasharray={at.flying ? '2 1.5' : undefined}
      />
      {/* A flying base's stem, seen from above. */}
      {at.flying ? <circle cx={box / 2} cy={box / 2} r={1.5} className="fill-parchment/70" /> : null}
    </svg>
  )
}

const longest = (size: Plain) => footprint(size)?.w ?? 0

function NeedsCard({ list, total }: { list: BaseNeed[]; total: number | null }) {
  const largest = Math.max(1, ...list.flatMap((need) => need.sizes.map(longest)))
  return (
    <div className="min-w-52 space-y-2 py-0.5">
      <p className="eyebrow text-faint">{total ? `Bases for ${total} models` : 'Bases'}</p>
      <ul className="space-y-1.5">
        {list.map((need, index) => (
          <li key={index} className="flex items-center gap-2.5">
            <BaseShape size={need.sizes[0]!} largest={largest} />
            <span className="readout w-6 shrink-0 text-right text-dim">{need.count === null ? '' : `${need.count}×`}</span>
            <span className="min-w-0">
              <span className="block font-semibold text-bone">
                {need.sizes.map((size, at) => {
                  const label = plainLabel(size)
                  return (
                    <span key={at}>
                      {at ? <span className="font-normal text-dim"> or </span> : null}
                      {label.main}
                      {label.note ? <span className="font-normal text-dim"> {label.note}</span> : null}
                    </span>
                  )
                })}
              </span>
              {need.who ? <span className="line-clamp-2 text-xs text-dim">{need.who}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function useBaseSize() {
  return useSyncExternalStore(
    subscribe,
    () => baseSize,
    () => null,
  )
}

/** Each line of a base size text: what takes it, where the line is not the whole unit's, and the size. */
function parts(value: string) {
  return value.split('\n').map((line) => {
    const at = line.lastIndexOf(': ')
    return at < 0 ? { who: null, size: line } : { who: line.slice(0, at), size: line.slice(at + 2) }
  })
}

/** A short form for a narrow cell: the size, the range of round sizes, or how many sizes. */
function short(value: string) {
  const sizes = [...new Set(parts(value).map((part) => part.size))]
  if (sizes.length === 1) return sizes[0]!
  const round = sizes.map((size) => /^~?(\d+(?:\.\d+)?)mm$/.exec(size)?.[1])
  if (round.every(Boolean)) {
    const numbers = round.map(Number)
    return `${Math.min(...numbers)}–${Math.max(...numbers)}mm`
  }
  return `${sizes.length} sizes`
}

/** One size on its own, or a row per model: who takes it, then the size. */
function BaseSizeList({ value, className = '' }: { value: string; className?: string }) {
  const lines = parts(value)
  if (lines.length === 1 && !lines[0]!.who) return <span className={className}>{lines[0]!.size}</span>
  return (
    <dl className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 ${className}`}>
      {lines.map((line, index) => (
        <div key={index} className="contents">
          <dt className="min-w-0 truncate" title={line.who ?? undefined}>
            {line.who ?? 'Otherwise'}
          </dt>
          <dd className="text-right whitespace-nowrap text-bone">{line.size}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Variant A: one dim line at the foot of the datasheet, under the keywords. */
export function BaseSizeLine({ value }: { value: string | null }) {
  const variant = useBaseSizeVariant()
  if (variant !== 'A' || !value) return null
  return (
    <div className="flex items-baseline gap-2 text-xs text-dim">
      <span className="eyebrow shrink-0 text-faint">Base</span>
      <BaseSizeList value={value} className="min-w-0 flex-1" />
    </div>
  )
}

/** Variant B: the model count's word opens the bases this loadout needs, counted from what each model holds. */
export function BaseSizeHint({ children, total }: { children: ReactNode; total?: number }) {
  const variant = useBaseSizeVariant()
  const list = useBaseNeeds()
  if (variant !== 'B' || !list?.length) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span tabIndex={0} className="cursor-help underline decoration-dotted decoration-faint underline-offset-4" />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom" align="start" className="block max-w-80 border border-edge bg-panel p-3 text-bone shadow-lg">
        <NeedsCard list={list} total={total ?? null} />
      </TooltipContent>
    </Tooltip>
  )
}

/** Variant C: a seventh cell beside the profile, shaped like a characteristic. */
export function BaseSizeCell({ value, children }: { value: string | null; children: ReactNode }) {
  const variant = useBaseSizeVariant()
  if (variant !== 'C' || !value) return <>{children}</>
  const several = value.includes('\n')
  const cell = (
    <>
      <p className="eyebrow">Base</p>
      <p className={`readout mt-0.5 text-sm ${several ? 'underline decoration-dotted decoration-faint underline-offset-4' : ''}`}>
        {short(value)}
      </p>
    </>
  )
  const box = 'flex min-w-14 flex-col items-center justify-center border-y border-l border-edge px-1.5 py-2 text-center'
  return (
    <div className="flex items-stretch">
      <div className="min-w-0 flex-1">{children}</div>
      {several ? (
        // Several sizes don't fit the cell, so it gives their range and lists them on hover.
        <Tooltip>
          <TooltipTrigger render={<div tabIndex={0} className={`${box} cursor-help`} />}>{cell}</TooltipTrigger>
          <TooltipContent role="tooltip" side="bottom" className="max-w-72">
            <p className="mb-1 font-semibold">Bases</p>
            <BaseSizeList value={value} />
          </TooltipContent>
        </Tooltip>
      ) : (
        <div className={box}>{cell}</div>
      )}
    </div>
  )
}

export function PrototypeSwitcher() {
  const variant = useBaseSizeVariant()
  const index = VARIANTS.findIndex((each) => each.key === variant)
  const go = (step: number) => {
    const next = VARIANTS[(index + step + VARIANTS.length) % VARIANTS.length]!
    const url = new URL(window.location.href)
    url.searchParams.set('variant', next.key)
    window.history.replaceState(window.history.state, '', url)
    notify()
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      if (event.key === 'ArrowLeft') go(-1)
      if (event.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (!import.meta.env.DEV) return null
  return (
    <div className="fixed bottom-4 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-full bg-white px-2 py-1 text-sm font-semibold text-black shadow-lg">
      <button type="button" aria-label="Previous variant" onClick={() => go(-1)} className="rounded-full p-1 hover:bg-black/10">
        <ChevronLeft className="size-4" />
      </button>
      <span>
        {variant} ({VARIANTS[index]!.name})
      </span>
      <button type="button" aria-label="Next variant" onClick={() => go(1)} className="rounded-full p-1 hover:bg-black/10">
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}
