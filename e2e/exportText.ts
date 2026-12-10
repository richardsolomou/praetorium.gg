/** A character's bullet in an exported list naming the unit it joins, as "• Leading: Immortals". */
export const joined = (host: string, joiner: string, role: 'Leading' | 'Supporting') =>
  new RegExp(`\\n${joiner} \\([^)]*\\)\\n(?: {2}•[^\\n]*\\n)* {2}• ${role}: ${host}\\n`)

/** A model line in an exported list, as "• 10x Immortal", with a piece of its wargear nested under it. */
export const carries = (model: string, piece: string) => new RegExp(`• ${model}\\n(?: +◦ [^\\n]*\\n)* +◦ \\d+x ${piece}`)
