export const joined = (host: string, joiner: string, role: 'Leading' | 'Supporting') =>
  new RegExp(`\\n${joiner} \\([^)]*\\)\\n(?: {2}•[^\\n]*\\n)* {2}• ${role}: ${host}\\n`)

export const carries = (model: string, piece: string) => new RegExp(`• ${model}\\n(?: +◦ [^\\n]*\\n)* +◦ \\d+x ${piece}`)
