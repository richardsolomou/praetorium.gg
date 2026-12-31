const FACTION_PREFIX = 'Faction: '

// Linking words a datasheet prints in lower case inside a keyword, as Masters of the Maelstrom.
const LINKING_WORDS = new Set(['a', 'and', 'at', 'for', 'in', 'of', 'on', 'the', 'to', 'with'])

/**
 * VS Data writes keywords in capitals; mixed case prints as it is (Hippogriff AFV), and in a capitalised one a word with a
 * digit or a Roman numeral stays (TX42, II) while a linking word after the first is lowered (Voidsmen-at-Arms) unless it
 * opens a hyphenated word (A-Bomb-Inable).
 */
export function printedKeyword(keyword: string): string {
  const prefix = keyword.startsWith(FACTION_PREFIX) ? FACTION_PREFIX : ''
  const rest = keyword.slice(prefix.length)
  if (/\p{Ll}/u.test(rest)) return keyword
  let first = true
  const part = (word: string, opensCompound: boolean) => {
    const lower = word.toLowerCase()
    const linking = !first && !opensCompound && LINKING_WORDS.has(lower)
    first = false
    // The first letter, past any opening quote: ‘IRON HAND’ STRAKEN as ‘Iron Hand’ Straken.
    return linking ? lower : lower.replace(/\p{L}/u, (letter) => letter.toUpperCase())
  }
  // The splits keep the spaces and the hyphens, which VS Data writes as non-breaking ones in some names.
  return (
    prefix +
    rest
      .split(/(\s+)/u)
      .map((word) =>
        /^\s*$/u.test(word) || /\d/.test(word) || /^[IVX]+$/.test(word)
          ? word
          : word
              .split(/([-‑])/u)
              .map((piece, at, pieces) => (piece === '-' || piece === '‑' ? piece : part(piece, at === 0 && pieces.length > 1)))
              .join(''),
      )
      .join('')
  )
}

/**
 * A keyword or weapon ability as the rules print it wherever a player reads one: INFANTRY, ANTI-non-MONSTER 2+. A faction
 * keyword loses its prefix, since what shows it says which kind it is.
 */
export const keywordCapitals = (keyword: string) =>
  keyword
    .replace(FACTION_PREFIX, '')
    .toUpperCase()
    .replaceAll(/(^|[\s:-])NON-/g, '$1non-')

export const isFactionKeyword = (keyword: string) => keyword.startsWith(FACTION_PREFIX)
