/** An escaped `<` cannot close the script element it is inlined in. */
export function scriptJson(value: unknown) {
  return JSON.stringify(value).replaceAll('<', '\\u003c')
}

// Compiling the reference as an object literal can exhaust the iOS renderer's memory; parsing JSON does not.
export function referenceJsonExpression(json: string) {
  return `JSON.parse(${scriptJson(json)})`
}
