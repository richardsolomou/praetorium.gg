import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../components/Dialog'
import { Problem } from '../../../components/Problem'
import { factionIndexQuery, factionQuery } from '../../../queries/references'
import { useHistoryDialog } from '../../../useHistoryDialog'
import { DetachmentsField, detachmentChoice, FactionField } from '../../rosters/ArmyChoiceFields'
import type { RosterAttachment } from '../useCommand'

const EMPTY = { catalogueId: '', detachmentIds: [] as string[] }

/**
 * Fielding an army for a place the viewer plays from its faction and Detachments alone, for a game against someone who
 * keeps no list here. Opened from the place's card by `useHistoryDialog('faction-only-army')`. The battle sets the army's
 * size (`factionOnlyFormat`), and the Mission step asks for its Force Disposition, so it asks for neither.
 */
export function FactionOnlyArmyChooser({
  limit,
  attachRoster,
  pending,
  problem,
}: {
  limit: number
  attachRoster: (command: RosterAttachment) => Promise<boolean>
  pending: boolean
  problem: string | null
}) {
  const [playerId, , close] = useHistoryDialog('faction-only-army')
  const open = playerId !== null
  const [setup, setSetup] = useState(EMPTY)
  // Setup's one `problem` holds whatever was refused last, so the picker shows it only once it has sent this army itself,
  // never a refusal it opened over.
  const [sent, setSent] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setSent(false)
  }
  // A refusal is about the choice that was sent, so changing the choice clears it.
  const choose = (next: typeof EMPTY) => {
    setSetup(next)
    setSent(false)
  }
  const indexRead = useQuery({ ...factionIndexQuery(), enabled: open })
  const factionRead = useQuery({ ...factionQuery(setup.catalogueId), enabled: open && Boolean(setup.catalogueId) })
  const faction = factionRead.data ?? null
  const list = { ...setup, limit, waivedRules: [] }
  const { toggled, unavailableIds, pointsError } = detachmentChoice(faction, list)
  const incomplete =
    !faction || (!setup.detachmentIds.length && !faction.withoutDetachments) || unavailableIds.length > 0 || Boolean(pointsError)
  const use = async () => {
    if (!playerId) return
    setSent(true)
    if (await attachRoster({ kind: 'attach-army-only', playerId, ...setup })) {
      setSetup(EMPTY)
      close()
    }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="text-2xl">Faction and detachment only</DialogTitle>
          <DialogDescription>
            For an opponent without a list here. The battle tracks this army’s score, CP and stratagems, but not its units. Nothing is saved
            to your rosters.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {sent && problem ? (
            <Problem>{problem}</Problem>
          ) : indexRead.error || factionRead.error ? (
            <Problem error={indexRead.error ?? factionRead.error} />
          ) : null}
          <div>
            <FactionField
              id="faction-only-faction"
              open={open}
              factionOptions={indexRead.data?.factions ?? []}
              faction={faction}
              catalogueId={setup.catalogueId}
              onChange={(catalogueId) => choose({ catalogueId, detachmentIds: [] })}
            />
          </div>
          <DetachmentsField
            key={setup.catalogueId}
            open={open}
            faction={faction}
            setup={list}
            onToggle={(id) => choose({ ...setup, detachmentIds: toggled(id) })}
            onRemoveUnavailable={() =>
              choose({ ...setup, detachmentIds: setup.detachmentIds.filter((id) => !unavailableIds.includes(id)) })
            }
          />
        </DialogBody>
        <DialogFooter className="flex-row flex-wrap items-center justify-end">
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button className="sm:min-w-40" disabled={pending || incomplete} onClick={() => void use()}>
            {pending ? 'Fielding…' : 'Use this army'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
