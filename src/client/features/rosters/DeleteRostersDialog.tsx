import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/AlertDialog'
import { countLabel } from '../../text'
import type { SavedRoster } from './rosterLibrary'

const NO_ROSTERS: readonly SavedRoster[] = []

/** Offers to archive instead whichever of the rosters are not archived already. */
export function DeleteRostersDialog({
  rosters = NO_ROSTERS,
  guest,
  onClose,
  onDelete,
  onArchive,
}: {
  /** Open while there are any. */
  rosters: readonly SavedRoster[] | undefined
  guest: boolean
  onClose: () => void
  onDelete: (ids: string[]) => void
  onArchive: (ids: string[]) => void
}) {
  const single = rosters.length === 1
  const unarchived = guest ? [] : rosters.filter((roster) => !roster.archived)
  const archivable = unarchived.length > 0
  const deleteAction = (
    <AlertDialogAction
      variant="destructive"
      className={archivable ? 'sm:mr-auto' : undefined}
      onClick={() => {
        onDelete(rosters.map((roster) => roster.id))
        onClose()
      }}
    >
      {single ? 'Delete roster' : `Delete ${countLabel(rosters.length, 'roster')}`}
    </AlertDialogAction>
  )
  return (
    <AlertDialog open={rosters.length > 0} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {single ? rosters[0]?.name : countLabel(rosters.length, 'roster')}?</AlertDialogTitle>
          <AlertDialogDescription>
            {guest
              ? 'This removes the roster from this device for good. A copy you brought to a battle is kept there.'
              : single
                ? archivable
                  ? 'Deleting removes the roster for good; archiving hides it until you unarchive it. Frozen copies in battles and hidden-list games are kept either way.'
                  : 'This removes the saved roster for good. Frozen copies in battles and hidden-list games are kept.'
                : archivable
                  ? 'Deleting removes these rosters for good; archiving hides them until you unarchive them. Frozen copies in battles and hidden-list games are kept either way.'
                  : 'This removes these saved rosters for good. Frozen copies in battles and hidden-list games are kept.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {archivable ? deleteAction : null}
          <AlertDialogCancel>{single ? 'Keep roster' : 'Keep rosters'}</AlertDialogCancel>
          {archivable ? (
            <AlertDialogAction
              onClick={() => {
                onArchive(unarchived.map((roster) => roster.id))
                onClose()
              }}
            >
              {single ? 'Archive roster' : `Archive ${countLabel(unarchived.length, 'roster')}`}
            </AlertDialogAction>
          ) : (
            deleteAction
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
