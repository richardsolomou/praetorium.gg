import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { GROUP_NAME_MAX_LENGTH } from '../../../core/group'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { updateGroup } from '../../functions'
import { useGroupRefresh, type Group } from './group'

type Props = { group: Group; open: boolean; onOpenChange: (open: boolean) => void }

export function RenameGroupDialog({ open, ...props }: Props) {
  return (
    <Dialog open={open} onOpenChange={props.onOpenChange}>
      {open ? <Rename {...props} /> : null}
    </Dialog>
  )
}

function Rename({ group, onOpenChange }: Omit<Props, 'open'>) {
  const [name, setName] = useState(group.name)
  const rename = useMutation({
    mutationFn: () =>
      updateGroup({
        data: {
          token: group.token,
          name: name.trim(),
          description: group.description,
          visibility: group.visibility,
          admission: group.admission,
        },
      }),
    onSettled: useGroupRefresh(group.token),
    onSuccess: () => onOpenChange(false),
  })
  return (
    <DialogContent size="sm" fit>
      <DialogHeader>
        <DialogTitle className="text-2xl">Rename</DialogTitle>
      </DialogHeader>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          rename.mutate()
        }}
      >
        <DialogBody>
          <Input
            aria-label="Name"
            value={name}
            maxLength={GROUP_NAME_MAX_LENGTH}
            disabled={rename.isPending}
            onChange={(event) => setName(event.target.value)}
          />
          {rename.error ? <Problem error={rename.error} /> : null}
        </DialogBody>
        <DialogFooter>
          <Button type="submit" disabled={rename.isPending || !name.trim()}>
            {rename.isPending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
