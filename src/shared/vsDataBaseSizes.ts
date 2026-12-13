import type { VsLoaded } from './vsLoaded'
import type { VsDataBaseSize, VsDataSingleBase, VsDataSummariesFile, VsDataUnit } from './vsData'

type Plain = Exclude<VsDataSingleBase, { alternatives: unknown }>

const FLYING_BASES = { large: 'Large Flying Base', small: 'Small Flying Base' } as const

/**
 * A named flying base's diameter: VS Data's own, which no official source prints, or the size Games Workshop sells
 * that flying base at where an older release leaves it out.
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
 * The Base characteristic of one VS Data stat line, as a datasheet's Unit profile prints it for its models: the size a
 * base gives those of `modelIds` it names, else the base the line's models take without other wargear. Where the line's
 * models stand on different bases, each is labelled by its models' names (`modelName`), as `baseSizeText` labels them.
 * Null where VS Data types none.
 */
export function lineBaseText(
  size: VsDataBaseSize | null | undefined,
  modelIds: readonly string[] | undefined,
  modelName: (id: string) => string = (id) => id,
): string | null {
  if (!size) return null
  if (typeof size === 'object' && 'byModel' in size) {
    const matching = size.byModel.filter((each) => modelIds?.some((model) => each.models.includes(model)))
    // A line naming none of its models stands for every one of them.
    const shown = (matching.length ? matching : size.byModel).flatMap((part) => {
      const text = lineBaseText(part.size, modelIds, modelName)
      return text ? [[named(part.models.map(modelName)), text] as const] : []
    })
    if (new Set(shown.map(([, text]) => text)).size <= 1) return shown[0]?.[1] ?? null
    return shown.map(([label, text]) => `${label}: ${text}`).join(', ')
  }
  return singleText(typeof size === 'object' && 'withWargear' in size ? size.size : size)
}

/** Models or wargear as a line names them, each once, as several E-COGs are one. */
const named = (names: readonly string[]) => [...new Set(names)].join(', ')

/** A base's lines, each labelled with what takes it where the line is not the whole unit's. */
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
 * The base size a datasheet shows for a unit, from VS Data: one line where every model shares it, else a line for
 * each of its models or wargear, as `Model: 32mm`. Null where VS Data gives the unit no base or leaves any of its
 * stat lines without one, as no official source prints most Warhammer Legends bases.
 */
export function baseSizeText(bases: VsDataUnit['bases']): string | null {
  if (!bases?.length || bases.some((base) => base.size === null)) return null
  const shown = bases.flatMap((base) => lines(base.size!, base.models ? named(base.models) : null))
  // Models whose stat lines differ but whose bases do not, as an Exarch and the Aspect Warriors it leads, share one line.
  if (new Set(shown.map(([, text]) => text)).size === 1) return shown[0]![1]
  return shown.map(([label, text]) => (label ? `${label}: ${text}` : text)).join('\n')
}

/**
 * Each unit's base size text from a compacted release, by the BSData entry ids VS Data aliases the unit by, and by each
 * datasheet the frozen units map (`units`, read as `idsIn` reads it) joins to the unit, as its stat lines are joined: a
 * copy another book prints, or an entry no alias names. An alias decides an entry both name. A book's own key is left
 * out, since a datasheet's base is read by its entry alone (`baseSizeOf`).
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

/** The base size a datasheet shows: VS Data's for its unit, or null where VS Data gives it none. */
export const baseSizeOf = (loaded: Pick<VsLoaded, 'baseSizes'>, entryId: string) => loaded.baseSizes?.[entryId] ?? null
