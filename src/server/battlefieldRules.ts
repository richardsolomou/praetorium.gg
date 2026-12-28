import { app } from './app'

export async function battlefieldRules() {
  const rules = await app().rulesFor()
  if (!rules) throw new Response('battlefields are unavailable right now', { status: 503 })
  return rules
}
