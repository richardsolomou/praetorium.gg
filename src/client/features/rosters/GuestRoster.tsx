import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageState } from '../../components/PageState'
import { factionQuery } from '../../queries'
import { clearGuestDraft, editGuestDraft, GUEST_PATH, type GuestDraft } from './guestDraft'
import { keepReviewedDraft } from './reviewedGuestDraft'
import { ListBuilder } from './ListBuilder'
import { adoptVisitorReminders } from './visitorReminders'
import { NO_PREP } from './rosterDraft'
import { BuilderFrame } from './guestDraftViews'

/** The builder for the one list a visitor keeps on this device, at the address an account will save it under. */
export function GuestRoster({
  guest,
  requested,
  print,
  onDiscard,
}: {
  guest: GuestDraft
  requested?: Parameters<typeof ListBuilder>[0]['requested']
  print?: boolean
  onDiscard: () => void
}) {
  const navigate = useNavigate()
  const [unkept, setUnkept] = useState(false)
  const factionResult = useQuery(factionQuery(guest.draft.catalogueId))
  const faction = factionResult.data
  const legacyReminders = guest.draft.prep?.reminders
  useEffect(() => adoptVisitorReminders(legacyReminders), [legacyReminders])

  if (factionResult.isPending) return <BuilderFrame />
  // The draft names a faction the army data does not hold now, or none has loaded yet.
  if (!faction) {
    return (
      <PageState
        headingLevel={1}
        title="This army is not available"
        explanation="The army data does not have this list's faction right now. Try again shortly, or start a new list."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button disabled={factionResult.isFetching} onClick={() => void factionResult.refetch()}>
              Try again
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                clearGuestDraft()
                onDiscard()
              }}
            >
              Start a new list
            </Button>
          </div>
        }
      />
    )
  }
  return (
    <main className="flex h-full w-full min-w-0 max-w-full flex-col overflow-x-hidden">
      {unkept ? (
        <p role="alert" className="border-b border-discarded/40 bg-discarded/5 px-3 py-2 text-xs text-discarded">
          This browser is not keeping the list. Allow browser storage to save it; reloading will lose it.
        </p>
      ) : null}
      <ListBuilder
        key={guest.id}
        prep={guest.draft.prep ?? NO_PREP}
        initial={{
          ...guest.draft,
          id: '',
          picks: [...guest.draft.picks],
          waivedRules: guest.draft.waivedRules ?? [],
          visibility: 'private',
          source: guest.draft.source ?? 'editable',
        }}
        initialFaction={faction}
        requested={requested}
        print={print}
        guest={{
          onDraftChange: ({ id: _saved, ...draft }) => {
            const kept = editGuestDraft(guest, draft)
            setUnkept(!kept)
            return kept
          },
          onReviewedChange: (draft, source) => {
            const kept = keepReviewedDraft(guest, draft, source)
            setUnkept(!kept)
            return kept
          },
          onSave: () => {
            void navigate({ to: '/sign-in', search: { next: GUEST_PATH, join: true } })
          },
        }}
      />
    </main>
  )
}
