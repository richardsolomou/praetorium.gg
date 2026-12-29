import type { BaseNeed, PlainBase } from '../../rosters/builder/baseNeeds'

function printedBase(text: string): PlainBase | null {
  if (text === 'Hull') return 'hull'
  if (text === 'Unique') return 'unique'
  const [, about, across, deep] = text.match(/(~?)([\d.]+)(?:x([\d.]+))?mm/) ?? []
  if (!across) return null
  const kind = text.match(/^(Large|Small) Flying Base/)?.[1]
  if (kind) return { flyingBase: kind === 'Large' ? 'large' : 'small', diameter: Number(across) }
  const flags = {
    ...(about ? { approximate: true as const } : {}),
    ...(text.endsWith('flying base') ? { flying: true as const } : {}),
  }
  return deep ? { length: Number(across), width: Number(deep), ...flags } : { diameter: Number(across), ...flags }
}

/**
 * The bases a datasheet prints (`baseSizeText`), read from its text because the page has that before VS Data's unit
 * loads, one entry per size. Empty where a line can't be read.
 */
export function printedBases(text: string | null): BaseNeed[] {
  const lines = (text ?? '').split('\n').filter(Boolean)
  const needs = new Map<string, BaseNeed>()
  for (const line of lines) {
    const at = line.lastIndexOf(': ')
    const who = at < 0 ? null : line.slice(0, at)
    const sizes = line
      .slice(at < 0 ? 0 : at + 2)
      .split(', ')
      .map(printedBase)
    if (!sizes.every((size) => size !== null)) return []
    const key = JSON.stringify(sizes)
    const names = [needs.get(key)?.who, who].filter(Boolean)
    needs.set(key, { count: null, sizes, who: names.join(', ') || null })
  }
  // The line naming nobody is for the models or wargear no other line names.
  return [...needs.values()].map((need) => (need.who === null && needs.size > 1 ? { ...need, who: 'Everyone else' } : need))
}
