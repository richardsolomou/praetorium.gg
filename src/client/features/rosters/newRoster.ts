import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { toast } from 'sonner'
import { playedArmyDraft, saveRoster, sharedRoster } from '../../functions'
import { ROSTER_NAME_MAX_LENGTH } from '../../../core/battle'
import { startingPicks } from '../../../core/combatPatrol'
import { NO_PREP, savedDraft } from './rosterDraft'
import { invalidateSavedRosters, meQuery } from '../../queries'
import { useState } from 'react'
import { EMPTY_SETUP, guestDraftOf, newGuestDraft, writeGuestDraft } from './guestDraft'
import { importedSetup, type MatchedImport } from './importedSetup'
import type { RosterSetup } from './RosterSetupDialog'
import type { MissionReference } from './rosterStart'

export type RosterReference =
  | 'datasheet'
  | 'datasheet-closing'
  | 'detachment'
  | 'detachment-closing'
  | 'faction'
  | 'faction-closing'
  | MissionReference

/**
 * A visitor's setup stays open if the browser refuses to keep the list, since a builder with nowhere to keep it would
 * lose it on the next reload.
 */
export function useNewRoster(reference?: RosterReference) {
  const { data: me } = useQuery(meQuery())
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const from = reference ? { reference } : {}
  const create = useMutation({
    onMutate: () => posthog.capture('roster_creation_submitted', from),
    onError: () => posthog.capture('roster_creation_failed', { reason: 'request', ...from }),
    mutationFn: ({ setup }: { setup: RosterSetup; add?: string }) =>
      saveRoster({ data: { ...setup, picks: startingPicks(setup), prep: null, source: 'editable' } }),
    onSuccess: async ({ id }, { add }) => {
      await invalidateSavedRosters(queryClient)
      await navigate({ to: '/rosters/$id', params: { id }, search: add ? { add } : {} })
    },
  })
  const [refused, setRefused] = useState(false)
  const start = (setup: RosterSetup, add?: string) => {
    if (me) return create.mutate({ setup, add })
    const guest = newGuestDraft(setup)
    if (!writeGuestDraft(guest)) return setRefused(true)
    posthog.capture('guest_roster_started', { limit: setup.limit, detachment_count: setup.detachmentIds.length, ...from })
    void navigate({ to: '/rosters/$id', params: { id: guest.id }, search: add ? { add } : {} })
  }
  /** A visitor's imported list, kept on this device as their one roster and opened in the builder. */
  const keepImported = (imported: MatchedImport) => {
    const guest = guestDraftOf({
      ...EMPTY_SETUP,
      ...importedSetup(imported, EMPTY_SETUP.limit),
      picks: imported.units,
      prep: null,
      source: imported.source,
    })
    if (!writeGuestDraft(guest)) return setRefused(true)
    void navigate({ to: '/rosters/$id', params: { id: guest.id } })
    toast.success('Roster draft imported', { description: imported.name })
  }
  return {
    start,
    keepImported,
    pending: create.isPending,
    saveError: refused ? 'This browser is not keeping lists. Allow browser storage to build one without an account.' : undefined,
    guest: !me,
  }
}

export async function copyRosterToDevice(id: string) {
  const roster = await sharedRoster({ data: { id } })
  if (!roster) throw new Error('That roster could not be loaded.')
  const { id: _source, ...draft } = savedDraft(roster, roster.prep ?? NO_PREP)
  const kept = guestDraftOf({ ...draft, name: draft.name ? `Copy of ${draft.name}`.slice(0, ROSTER_NAME_MAX_LENGTH) : '' })
  if (!writeGuestDraft(kept)) throw new Error('This browser is not keeping lists.')
  return { id: kept.id }
}

export async function copyPlayedArmyToDevice(army: { token: string; playerId: string }) {
  const { id: _none, ...draft } = await playedArmyDraft({ data: army })
  const kept = guestDraftOf({ ...draft, source: 'editable' })
  if (!writeGuestDraft(kept)) throw new Error('This browser is not keeping lists.')
  return { id: kept.id }
}
