/**
 * The option each choice on a key's path takes: a key is `<choice key>|<option ID>`, and a choice another option opens
 * is keyed beneath it (`<choice>/<option>/<choice>`).
 */
function optionsTaken(key: string) {
  const [path = '', option = ''] = key.split('|')
  const parts = path.split('/')
  const taken = new Map<string, string>()
  for (let at = 0; at + 1 < parts.length; at += 2) taken.set(parts.slice(0, at + 1).join('/'), parts[at + 1]!)
  taken.set(path, option)
  return taken
}

/**
 * Whether one build can take both keys: never where they take different options of a choice that holds one
 * (`room`), as an option and another beneath a different option of the same choice. A choice of unknown room is read as
 * holding several, so such keys stay paired.
 */
export function takenTogether(one: string, other: string, roomOf: (choice: string) => number | undefined) {
  const theirs = optionsTaken(other)
  for (const [choice, option] of optionsTaken(one)) {
    const taken = theirs.get(choice)
    if (taken !== undefined && taken !== option && roomOf(choice) === 1) return false
  }
  return true
}
