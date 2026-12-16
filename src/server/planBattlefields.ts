import { plannedLayoutOf } from '../contracts/deploymentPlans'
import type { TerrainLayout } from '../contracts/terrain'
import { terrainMatchupIds } from '../contracts/terrainReference'
import { battlefieldDigest } from '../shared/battlefieldDigest'
import type { LoadedRules } from '../shared/rules'

const digests = new WeakMap<LoadedRules, WeakMap<TerrainLayout, Promise<string>>>()

/**
 * The fingerprint of the battlefield a saved plan's key names, drawn as the planner draws it from these rules: the
 * layout the key's pairing finds by its ID (`terrainReferences`) and that layout's deployment (`gameReferences`). Null
 * when the rules don't hold that layout for that pairing, which never counts as the board a device drew.
 */
export function planBattlefieldDigest(rules: LoadedRules | null, layoutKey: string): Promise<string | null> {
  const planned = plannedLayoutOf(layoutKey)
  if (!rules || !planned) return Promise.resolve(null)
  const matchups = terrainMatchupIds([planned.you, planned.opponent])
  const layout = rules.terrainLayouts.find((each) => matchups.includes(each.matchupId) && each.id === planned.layoutId)
  if (!layout) return Promise.resolve(null)
  let byLayout = digests.get(rules)
  if (!byLayout) digests.set(rules, (byLayout = new WeakMap()))
  let digest = byLayout.get(layout)
  if (!digest) {
    const deployment = rules.deployments.find((each) => each.id === layout.deploymentId)
    digest = battlefieldDigest(layout, deployment, rules.terrainTemplates)
    byLayout.set(layout, digest)
  }
  return digest
}
