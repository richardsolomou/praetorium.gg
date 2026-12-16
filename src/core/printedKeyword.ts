// Linking words a datasheet prints in lower case inside a keyword, as Masters of the Maelstrom.
const LINKING_WORDS = new Set(['a', 'and', 'at', 'for', 'in', 'of', 'on', 'the', 'to', 'with'])

/**
 * A keyword as a datasheet prints it. VS Data writes a VS pick's keywords in capitals, as INFANTRY and Faction: C'TAN,
 * where the datasheet page prints Infantry and Faction: C'tan. A keyword already in mixed case, as a catalogue's are,
 * prints as it is, so Hippogriff AFV keeps its acronym. In a capitalised one, a word holding a digit or a Roman numeral
 * (TX42, UR-025, II) stays in capitals, each part of a hyphenated word starts with a capital (Tech-Priest), and a
 * linking word after the first prints in lower case (Voidsmen-at-Arms).
 */
export function printedKeyword(keyword: string): string {
  const prefix = keyword.startsWith('Faction: ') ? 'Faction: ' : ''
  const rest = keyword.slice(prefix.length)
  if (/\p{Ll}/u.test(rest)) return keyword
  let first = true
  const part = (word: string) => {
    const lower = word.toLowerCase()
    const linking = !first && LINKING_WORDS.has(lower)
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
              .map((piece) => (piece === '-' || piece === '‑' ? piece : part(piece)))
              .join(''),
      )
      .join('')
  )
}
