import { useMatch } from '@tanstack/react-router'

export function useReferenceFaction() {
  return useMatch({ from: '/factions/$catalogueId', shouldThrow: false })?.loaderData?.faction
}
