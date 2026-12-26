import type { VsLoaded } from './vsLoaded'
import type { VsDataBaseSize, VsDataSingleBase, VsDataSummariesFile, VsDataUnit } from './vsData'

type Plain = Exclude<VsDataSingleBase, { alternatives: unknown }>

const FLYING_BASES = { large: 'Large Flying Base', small: 'Small Flying Base' } as const

/**
 * VS Data's own, which no official source prints, or the size Games Workshop sells that flying base
 * at where an older release leaves it out.
 */
export const flyingBaseDiameter = (size: Extract<Plain, { flyingBase: unknown }>) =>
  size.diameter ?? { large: 60, small: 32 }[size.flyingBase]

function plainText(size: Plain): string {
  if (size === 'hull') return 'Hull'
  if (size === 'unique') return 'Unique'
  if ('flyingBase' in size) return `${FLYING_BASES[size.flyingBase]} (Ø${flyingBaseDiameter(size)}mm)`
  const about = size.approximate ? '~' : ''
  const flying = size.flying ? ' flying base' : ''
  return 'diameter' in size ? `${about}${size.diameter}mm${flying}` : `${about}${size.length}x${size.width}mm Oval Base${flying}`
}

const singleText = (size: VsDataSingleBase) =>
  typeof size === 'object' && 'alternatives' in size ? size.alternatives.map(plainText).join(', ') : plainText(size)

/**
 * The size given to the `modelIds` it names, else the base the line's models take without other
 * wargear; null where VS Data types none.
 */
export function lineBaseText(size: VsDataBaseSize | null | undefined, modelIds: readonly string[] | undefined): string | null {
  if (!size) return null
  if (typeof size === 'object' && 'byModel' in size) {
    // A line that stands for models of different bases prints each, as one line for a Sergeant and
    // their squad.
    const parts = size.byModel.filter((each) => modelIds?.some((model) => each.models.includes(model)))
    const texts = [...new Set((parts.length ? parts : size.byModel.slice(0, 1)).flatMap((part) => lineBaseText(part.size, modelIds) ?? []))]
    return texts.length ? texts.join(', ') : null
  }
  return singleText(typeof size === 'object' && 'withWargear' in size ? size.size : size)
}

/** Each once, as several E-COGs are one. */
const named = (names: readonly string[]) => [...new Set(names)].join(', ')

/** Each labelled with what takes it where the line is not the whole unit's. */
function lines(size: VsDataBaseSize, label: string | null): [string | null, string][] {
  if (typeof size === 'object' && 'byModel' in size) return size.byModel.flatMap((part) => lines(part.size, named(part.models)))
  if (typeof size === 'object' && 'withWargear' in size)
    return [
      [label, singleText(size.size)],
      ...size.withWargear.map((part): [string, string] => [
        label ? `${label} with ${named(part.wargear)}` : named(part.wargear),
        singleText(part.size),
      ]),
    ]
  return [[label, singleText(size)]]
}

/**
 * One line where every model shares it, else one each as `Model: 32mm`; null where any stat line
 * has none, as no official source prints most Warhammer Legends bases.
 */
export function baseSizeText(bases: VsDataUnit['bases']): string | null {
  if (!bases?.length || bases.some((base) => base.size === null)) return null
  const shown = bases.flatMap((base) => lines(base.size!, base.models ? named(base.models) : null))
  // Models whose stat lines differ but whose bases do not, as an Exarch and the Aspect Warriors it
  // leads, share one line.
  if (new Set(shown.map(([, text]) => text)).size === 1) return shown[0]![1]
  return shown.map(([label, text]) => (label ? `${label}: ${text}` : text)).join('\n')
}

/**
 * By the BSData entry IDs VS Data aliases the unit by, then those the frozen units map joins to it,
 * as a copy another book prints; a book's own key is left out, since a base is read by its entry
 * alone (`baseSizeOf`).
 */
export function baseSizesByEntry(
  release: Pick<VsDataSummariesFile, 'units' | 'entries'>,
  units: ReadonlyMap<string, string> = new Map(),
): Record<string, string> {
  const texts = new Map(
    Object.entries(release.units).flatMap(([id, unit]) => {
      const text = baseSizeText(unit.bases)
      return text ? [[id, text] as const] : []
    }),
  )
  const joined = [...units].flatMap(([entryId, unit]) => {
    const text = texts.get(unit)
    return text && !entryId.includes('/') ? [[entryId, text] as const] : []
  })
  const aliased = [...texts].flatMap(([id, text]) =>
    (release.entries[`unit:${id}`] ?? []).flatMap((alias) =>
      alias.startsWith('bsdata.') ? [[alias.slice('bsdata.'.length).replaceAll('.', '-'), text] as const] : [],
    ),
  )
  return Object.fromEntries([...joined, ...aliased])
}

export const baseSizeOf = (loaded: Pick<VsLoaded, 'baseSizes'>, entryId: string) => loaded.baseSizes?.[entryId] ?? null
