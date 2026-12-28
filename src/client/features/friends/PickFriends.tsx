import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Check, Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { GROUP_NAME_MAX_LENGTH } from '../../../core/group'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { SearchField } from '../../components/SearchField'
import { addGroupMembers, createGroup } from '../../functions'
import { nameColour } from '../../playerName'
import { advanceOnboarding } from '../onboarding/onboarding'
import { AFTER_WRITE } from '../../productSignals'
import { friendshipsQuery, groupKey, groupsKey, groupStandingsKeys, meQuery } from '../../queries'
import { countLabel, formatList } from '../../text'
import { matchesSearch } from '../../../core/text'

type Friend = { id: string; name: string; image?: string | null; colour?: string | null }

/** Past this many, finding a friend by name is quicker than reading down the list. */
const SEARCHED_FROM = 8

/** `onCreated` keeps the reader where they are; without it the new group opens. */
export function NewGroupButton({
  variant,
  className,
  onCreated,
  children = 'New group',
}: {
  variant?: 'ghost' | 'outline'
  className?: string
  onCreated?: (token: string) => void
  /** What it reads where space is short; it is always named New group. */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        data-onboarding={onCreated ? undefined : 'create-group'}
        variant={variant}
        className={className}
        size={variant ? 'sm' : undefined}
        aria-label="New group"
        onClick={() => {
          if (!onCreated) advanceOnboarding('group', 'group-start', 'group-create')
          setOpen(true)
        }}
      >
        <Plus /> {children}
      </Button>
      <Dialog sheet="fit" open={open} onOpenChange={setOpen}>
        {open ? <NewGroup onClose={() => setOpen(false)} onCreated={onCreated} /> : null}
      </Dialog>
    </>
  )
}

function NewGroup({ onClose, onCreated }: { onClose: () => void; onCreated?: (token: string) => void }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { data: me } = useQuery(meQuery())
  const { data } = useQuery(friendshipsQuery())
  const friends = data?.friends ?? []
  const [picked, setPicked] = useState<readonly string[]>([])
  const [name, setName] = useState('')
  const named = friends.filter((friend) => picked.includes(friend.id)).map((friend) => friend.name)
  const fallback = formatList([...(me ? [me.name] : []), ...named]).slice(0, GROUP_NAME_MAX_LENGTH)
  const create = useMutation({
    mutationFn: () =>
      createGroup({
        data: { name: name.trim() || fallback, description: '', memberIds: [...picked] },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: groupsKey() }, AFTER_WRITE),
    onSuccess: async ({ token }) => {
      onClose()
      if (onCreated) return onCreated(token)
      advanceOnboarding('group', 'group-create', 'group-invite')
      await navigate({ to: '/groups/$token', params: { token } })
    },
  })
  return (
    <DialogContent size="sm" showCloseButton={!create.isPending} aria-busy={create.isPending}>
      <DialogHeader>
        <DialogTitle className="text-2xl">Who do you play with?</DialogTitle>
        <DialogDescription>Your battles together get their own score and history.</DialogDescription>
      </DialogHeader>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          // The dialog's React parent may be another form, such as setup's.
          event.stopPropagation()
          create.mutate()
        }}
      >
        <DialogBody>
          <FriendChoices friends={friends} picked={picked} disabled={create.isPending} onChange={setPicked} />
          <div className="space-y-1.5">
            <Label htmlFor="group-name">Name (optional)</Label>
            <Input
              id="group-name"
              value={name}
              maxLength={GROUP_NAME_MAX_LENGTH}
              placeholder={named.length ? fallback : 'Named after who is in it'}
              disabled={create.isPending}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <p className="text-sm text-dim">Someone missing? You can send an invite link once the group is made.</p>
          {create.error ? <Problem error={create.error} /> : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={create.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button data-onboarding="group-create" type="submit" disabled={create.isPending || (!picked.length && !name.trim())}>
            {create.isPending ? 'Creating…' : picked.length ? `Create with ${countLabel(picked.length, 'friend')}` : 'Create'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

export function AddPeopleDialog({
  token,
  memberIds,
  open,
  onOpenChange,
}: {
  token: string
  memberIds: readonly string[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog sheet="fit" open={open} onOpenChange={onOpenChange}>
      {open ? <AddPeople token={token} memberIds={memberIds} onClose={() => onOpenChange(false)} /> : null}
    </Dialog>
  )
}

function AddPeople({ token, memberIds, onClose }: { token: string; memberIds: readonly string[]; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { data } = useQuery(friendshipsQuery())
  const friends = (data?.friends ?? []).filter((friend) => !memberIds.includes(friend.id))
  const [picked, setPicked] = useState<readonly string[]>([])
  const add = useMutation({
    mutationFn: () => addGroupMembers({ data: { token, userIds: [...picked] } }),
    onSettled: () =>
      Promise.all(
        [groupKey(token), groupsKey(), groupStandingsKeys()].map((queryKey) => queryClient.invalidateQueries({ queryKey }, AFTER_WRITE)),
      ),
    onSuccess: onClose,
  })
  return (
    <DialogContent size="sm" showCloseButton={!add.isPending} aria-busy={add.isPending}>
      <DialogHeader>
        <DialogTitle className="text-2xl">Add people</DialogTitle>
        <DialogDescription>They join at once and see your battles together.</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <FriendChoices
          friends={friends}
          picked={picked}
          disabled={add.isPending}
          empty="All your friends are here already. Send an invite link to bring in someone else."
          onChange={setPicked}
        />
        {add.error ? <Problem error={add.error} /> : null}
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" disabled={add.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={add.isPending || !picked.length} onClick={() => add.mutate()}>
          {add.isPending ? 'Adding…' : picked.length ? `Add ${countLabel(picked.length, 'friend')}` : 'Add'}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}

function FriendChoices({
  friends,
  picked,
  disabled,
  empty = 'No friends yet. Name the group, then send its invite link.',
  onChange,
}: {
  friends: readonly Friend[]
  picked: readonly string[]
  disabled: boolean
  empty?: string
  onChange: (picked: readonly string[]) => void
}) {
  const [query, setQuery] = useState('')
  const shown = query.trim() ? friends.filter((friend) => matchesSearch(friend.name, query)) : friends
  if (!friends.length) return <p className="text-sm text-dim">{empty}</p>
  return (
    <div>
      {friends.length >= SEARCHED_FROM ? (
        <SearchField
          className="mb-3"
          value={query}
          onChange={setQuery}
          placeholder="Search your friends"
          label="Search your friends"
          clearLabel="Empty the search"
        />
      ) : null}
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {shown.map((friend) => {
          const chosen = picked.includes(friend.id)
          return (
            <li key={friend.id}>
              <button
                type="button"
                aria-pressed={chosen}
                disabled={disabled}
                className={cn(
                  'flex min-h-13 w-full items-center gap-3 bleed-px-2 py-2 text-left hover:bg-raised',
                  chosen && 'bg-parchment/8',
                )}
                onClick={() => onChange(chosen ? picked.filter((id) => id !== friend.id) : [...picked, friend.id])}
              >
                <PlayerAvatar name={friend.name} image={friend.image} className="size-9 text-xs" />
                <span className="min-w-0 flex-1 truncate font-semibold" style={nameColour(friend)}>
                  {friend.name}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-full border',
                    chosen ? 'border-parchment bg-parchment text-void' : 'border-runner-hi',
                  )}
                >
                  {chosen ? <Check className="size-4" /> : null}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
