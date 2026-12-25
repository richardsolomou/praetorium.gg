import { useQuery } from '@tanstack/react-query'
import type { BattleSize } from '../../core/battleFormat'
import { factionIndexQuery } from '../queries'

/**
 * Of the faction's rules version, else edition `editionId`, else the default one, so a restriction states the allowance
 * its list is checked against.
 */
export function useBattleSizes(catalogueId?: string | null, editionId?: string | null): readonly BattleSize[] | undefined {
  const { data } = useQuery(factionIndexQuery())
  if (!data?.battleSizes) return undefined
  const factions = data.factions
  const faction = factions.find((candidate) => candidate.id === catalogueId)
  const edition = faction
    ? (faction.edition?.id ?? '')
    : (editionId ?? factions.find((candidate) => candidate.isDefault)?.edition?.id ?? '')
  return data.battleSizes[edition]
}
