import { structured } from './agentTools'

// Red-first stub: the test that describes compare_units lands before the tool does.
export async function compareUnits(input: { mode: string }) {
  return structured({ mode: input.mode, defenders: [] })
}
