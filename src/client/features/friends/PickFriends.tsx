import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Check, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { GROUP_NAME_MAX_LENGTH } from '../../../core/group'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { SearchField } from '../../components/SearchField'
import { addGroupMembers, createGroup } from '../../functions'
import { nameColour } from '../../playerName'
import { GuideHelp } from '../onboarding/GuideHelp'
import { advanceOnboarding } from '../onboarding/onboarding'
import { AFTER_WRITE } from '../../productSignals'
import { friendshipsQuery, groupKey, groupsKey, groupStandingsKeys, meQuery } from '../../queries'
import { countLabel, formatList } from '../../text'
import { matchesSearch } from '../../../core/text'

type Friend = { id: string; name: string; image?: string | null; colour?: string | null }

/** Past this many, finding a friend by name is quicker than reading down the list. */
const SEARCHED_FROM = 8
/** Friends listed beside a group before a search. */
const ADDABLE_SHOWN = 4

type OnCreated = (token: string) => void

/** `onCreated` keeps the reader where they are; without it the new group opens. */
export function NewGroupButton({ variant, onCreated }: { variant: 'ghost' | 'outline'; onCreated: OnCreated }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant={variant} size="sm" onClick={() => setOpen(true)}>
        <Plus /> New group
      </Button>
      <NewGroupDialog open={open} onOpenChange={setOpen} onCreated={onCreated} />
    </>
  )
}

export function NewGroupDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: OnCreated
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <NewGroup onClose={() => onOpenChange(false)} onCreated={onCreated} /> : null}
    </Dialog>
  )
}

function NewGroup({ onClose, onCreated }: { onClose: () => void; onCreated?: OnCreated }) {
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
    <DialogContent
      size="sm"
      showCloseButton={!create.isPending}
      aria-busy={create.isPending}
      // The guide goes on to the new group's page, which only opens without `onCreated`.
      actions={
        onCreated ? undefined : (
          <GuideHelp task="group" step="group-create">
            Group guide
          </GuideHelp>
        )
      }
    >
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
          <DialogClose disabled={create.isPending} render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button data-onboarding="group-create" type="submit" disabled={create.isPending || (!picked.length && !name.trim())}>
            {create.isPending ? 'Creating…' : picked.length ? `Create with ${countLabel(picked.length, 'friend')}` : 'Create'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

/** Puts friends in a group. Nothing shows once every friend is in it. */
export function AddPeople({ token, memberIds }: { token: string; memberIds: readonly string[] }) {
  const queryClient = useQueryClient()
  const { data } = useQuery(friendshipsQuery())
  const friends = (data?.friends ?? []).filter((friend) => !memberIds.includes(friend.id))
  const [picked, setPicked] = useState<readonly string[]>([])
  // Someone picked may have joined by themselves since.
  const adding = picked.filter((id) => friends.some((friend) => friend.id === id))
  const add = useMutation({
    mutationFn: () => addGroupMembers({ data: { token, userIds: adding } }),
    onSettled: () =>
      Promise.all(
        [groupKey(token), groupsKey(), groupStandingsKeys()].map((queryKey) => queryClient.invalidateQueries({ queryKey }, AFTER_WRITE)),
      ),
    onSuccess: () => setPicked([]),
  })
  if (!friends.length) return null
  return (
    <section aria-label="Add friends" aria-busy={add.isPending} className="space-y-3">
      <h3 className="text-xs font-bold text-dim">Add friends</h3>
      <FriendChoices friends={friends} picked={adding} disabled={add.isPending} limit={ADDABLE_SHOWN} onChange={setPicked} />
      {add.error ? <Problem error={add.error} /> : null}
      {adding.length ? (
        <Button className="w-full" disabled={add.isPending} onClick={() => add.mutate()}>
          {add.isPending ? 'Adding…' : `Add ${countLabel(adding.length, 'friend')}`}
        </Button>
      ) : null}
    </section>
  )
}

function FriendChoices({
  friends,
  picked,
  disabled,
  limit = Infinity,
  onChange,
}: {
  friends: readonly Friend[]
  picked: readonly string[]
  disabled: boolean
  /** The most to list at once, besides those picked; the rest are found by name. */
  limit?: number
  onChange: (picked: readonly string[]) => void
}) {
  const [query, setQuery] = useState('')
  const found = query.trim() ? friends.filter((friend) => matchesSearch(friend.name, query)) : friends
  const listed = new Set([...picked, ...found.flatMap(({ id }) => (picked.includes(id) ? [] : [id])).slice(0, limit)])
  const shown = found.filter((friend) => listed.has(friend.id))
  if (!friends.length) return <p className="text-sm text-dim">No friends yet. Name the group, then send its invite link.</p>
  return (
    <div>
      {friends.length >= Math.min(SEARCHED_FROM, limit + 1) ? (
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
