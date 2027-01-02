import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { battleSizeName, DEFAULT_GAME_LIMIT, detachmentLimit } from '../../../../core/battleFormat'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/Dialog'
import { Problem } from '../../../components/Problem'
import { BattleSizeField } from '../../../components/SetupPicker'
import { factionIndexQuery, factionQuery } from '../../../queries/references'
import { useHistoryDialog } from '../../../useHistoryDialog'
import { DetachmentsField, FactionField } from '../../rosters/ArmyChoiceFields'
import { detachmentChoice } from '../../rosters/setupChanges'
import type { RosterAttachment } from '../useCommand'

// The battle size lives with the choice, so a fielded army leaves the next one back at Strike Force.
const EMPTY = { catalogueId: '', detachmentIds: [] as string[], limit: DEFAULT_GAME_LIMIT as number }

/**
 * For a game where that army keeps no list here; the battle sets the army's size where it has one
 * (`factionOnlyFormat`), else `limit` is null and the dialog asks for it.
 */
export function FactionOnlyArmyChooser({
  limit,
  attachRoster,
  pending,
  problem,
}: {
  limit: number | null
  attachRoster: (command: RosterAttachment) => Promise<boolean>
  pending: boolean
  problem: string | null
}) {
  const [playerId, , close] = useHistoryDialog('faction-only-army')
  const open = playerId !== null
  const [setup, setSetup] = useState(EMPTY)
  const chosenLimit = limit ?? setup.limit
  // Setup's one `problem` holds whatever was refused last, so it shows only once this army itself was sent.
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
  const list = { ...setup, limit: chosenLimit, waivedRules: [] }
  const { toggled, unavailableIds, pointsError } = detachmentChoice(faction, list)
  const incomplete =
    !faction || (!setup.detachmentIds.length && !faction.withoutDetachments) || unavailableIds.length > 0 || Boolean(pointsError)
  // A smaller size can hold fewer Detachments, as King of the Colosseum holds one, so the extra ones go with the change.
  const changeSize = (next: number) => choose({ ...setup, limit: next, detachmentIds: setup.detachmentIds.slice(0, detachmentLimit(next)) })
  const use = async () => {
    if (!playerId) return
    setSent(true)
    // A size the table already sets goes unsent, so it is never contradicted.
    const { limit: size, ...army } = setup
    if (await attachRoster({ kind: 'attach-army-only', playerId, ...army, ...(limit === null ? { limit: size } : {}) })) {
      setSetup(EMPTY)
      close()
    }
  }
  return (
    <Dialog sheet="tall" history={false} open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle className="text-2xl">Faction and detachment only</DialogTitle>
          <DialogDescription>
            For an army without a list here. The battle tracks its score, CP and stratagems, but not its units. Nothing is saved to your
            rosters.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          {sent && problem ? (
            <Problem>{problem}</Problem>
          ) : indexRead.error || factionRead.error ? (
            <Problem error={indexRead.error ?? factionRead.error} />
          ) : null}
          {limit === null ? (
            <div>
              <Label className="eyebrow block" htmlFor="faction-only-size">
                Battle size
              </Label>
              <BattleSizeField
                id="faction-only-size"
                limit={setup.limit}
                value={battleSizeName(setup.limit)}
                sizes={faction?.battleSizes}
                className="mt-1 h-11 w-full"
                onChoose={changeSize}
              />
            </div>
          ) : null}
          <div>
            <FactionField
              id="faction-only-faction"
              open={open}
              factionOptions={indexRead.data?.factions ?? []}
              faction={faction}
              catalogueId={setup.catalogueId}
              onChange={(catalogueId) => choose({ ...setup, catalogueId, detachmentIds: [] })}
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
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button className="sm:min-w-40" disabled={pending || incomplete} onClick={() => void use()}>
            {pending ? 'Fielding…' : 'Use this army'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
