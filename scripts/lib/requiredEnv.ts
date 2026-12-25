/** Secrets pasted into CI often carry surrounding whitespace. */
export function requiredEnv(name: string, environment: NodeJS.ProcessEnv = process.env) {
  const value = environment[name]?.trim()
  if (!value) throw new Error(`${name} is required`)
  if (/[\r\n]/.test(value)) throw new Error(`${name} must be one line`)
  return value
}
