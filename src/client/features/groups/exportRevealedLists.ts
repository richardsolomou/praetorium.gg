import { useMutation, useQuery } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { version } from '../../../../package.json'
import { sealedEventRosterBundle } from '../../../core/sealedEventRosterBundle'
import { safeFileName } from '../../downloadFile'
import { factionFor } from '../../factions'
import { openRevealedSealedEventRosters } from '../../functions'
import { factionIndexQuery, gameReferencesQuery } from '../../queries'
import { useExportText } from '../../useCopyText'
import { dispositionIn } from '../battle/setup/chrome'
import type { RevealedEntry } from '../sealedEvents/SealedEventRevealedLists'

/** Every revealed list of a game as one text file, or on the clipboard in the app. */
export function useExportRevealedLists({
  token,
  event,
  entries,
  nameOf,
}: {
  token: string
  event: string
  entries: readonly RevealedEntry[]
  nameOf: (userId: string) => string
}) {
  const { data: factions } = useQuery(factionIndexQuery())
  const { data: references } = useQuery(gameReferencesQuery())
  const { exportText, native, copied, problem } = useExportText()
  const bundle = (read: Awaited<ReturnType<typeof openRevealedSealedEventRosters>>) => {
    const sealed = new Map(read.map((entry) => [entry.userId, entry.roster]))
    const text = sealedEventRosterBundle({
      event,
      capturedAt: new Date(),
      rosters: entries.map((entry) => {
        const player = nameOf(entry.userId)
        const roster = sealed.get(entry.userId)
        if (roster === undefined) return { player, absent: 'No roster yet. It was unsealed for a replacement.' }
        if (roster === null) return { player, absent: 'This roster can’t be shown.' }
        const catalogueId = roster.built?.catalogueId ?? ''
        // The page's faction is the army it last read, which a list sealed again since may have changed.
        const shown = entry.army?.catalogueId === catalogueId ? entry.armyFaction?.displayName : undefined
        return { player, roster, faction: shown ?? factionFor(factions, catalogueId)?.displayName ?? catalogueId }
      }),
      dispositionName: (id) => dispositionIn(references, id)?.name,
      version,
    })
    posthog.capture('sealed_event_rosters_exported', { rosters: sealed.size })
    return text
  }
  // The export starts during the tap, because iOS refuses a clipboard write started once the network answers.
  const exported = useMutation({ mutationFn: (started: Promise<void>) => started })
  return {
    native,
    copied,
    problem,
    error: exported.error,
    pending: exported.isPending,
    exportLists: () =>
      exported.mutate(
        exportText(openRevealedSealedEventRosters({ data: { token, eventToken: token } }).then(bundle), {
          name: `${safeFileName(event, 'game')}-lists.txt`,
          type: 'text/plain;charset=utf-8',
          operation: 'sealed_event_rosters_export_copy',
        }),
      ),
  }
}
