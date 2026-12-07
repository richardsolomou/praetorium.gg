import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DEFAULT_GAME_LIMIT, factionOnlyFormat } from '../../../../core/battle'
import { FACTION_ONLY_OFFLINE } from '../../../offline/offlineRefusal'
import type { BattleView } from '../../../../core/battleView'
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
 * size, and the Mission step asks for its Force Disposition, so it asks for neither.
 */
export function FactionOnlyArmyChooser({
  view,
  attachRoster,
  pending,
  problem,
}: {
  view: BattleView
  attachRoster: (command: RosterAttachment) => Promise<boolean>
  pending: boolean
  problem: string | null
}) {
  const [playerId, , close] = useHistoryDialog('faction-only-army')
  const format = factionOnlyFormat(view, view.creatorId)
  const open = playerId !== null && format !== null
  const [setup, setSetup] = useState(EMPTY)
  const indexRead = useQuery({ ...factionIndexQuery(), enabled: open })
  const factionRead = useQuery({ ...factionQuery(setup.catalogueId), enabled: open && Boolean(setup.catalogueId) })
  const faction = factionRead.data ?? null
  const list = { ...setup, limit: format?.limit ?? DEFAULT_GAME_LIMIT, waivedRules: [] }
  const { toggled, unavailableIds, pointsError } = detachmentChoice(faction, list)
  const incomplete =
    !faction || (!setup.detachmentIds.length && !faction.withoutDetachments) || unavailableIds.length > 0 || Boolean(pointsError)
  const use = async () => {
    if (!playerId) return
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
          {problem ? (
            <Problem>{problem}</Problem>
          ) : indexRead.isError || factionRead.isError ? (
            // Offline with no faction data saved, the picker has nothing to offer, and fielding needs the service anyway.
            <Problem>{FACTION_ONLY_OFFLINE}</Problem>
          ) : null}
          <div>
            <FactionField
              id="faction-only-faction"
              open={open}
              factionOptions={indexRead.data?.factions ?? []}
              faction={faction}
              catalogueId={setup.catalogueId}
              onChange={(catalogueId) => setSetup({ catalogueId, detachmentIds: [] })}
            />
          </div>
          <DetachmentsField
            key={setup.catalogueId}
            open={open}
            faction={faction}
            setup={list}
            onToggle={(id) => setSetup({ ...setup, detachmentIds: toggled(id) })}
            onRemoveUnavailable={() =>
              setSetup({ ...setup, detachmentIds: setup.detachmentIds.filter((id) => !unavailableIds.includes(id)) })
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
