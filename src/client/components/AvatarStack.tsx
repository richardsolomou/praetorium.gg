import { cn } from '@/lib/utils'
import { PlayerAvatar } from './PlayerAvatar'

type Person = { id: string; name: string; image?: string | null }

/** Up to three people overlapping in the space of one avatar, so a row for several lines up with a row for one. */
export function AvatarStack({ people, className }: { people: readonly Person[]; className?: string }) {
  const [first, second, third] = people
  if (!second) return <PlayerAvatar name={first?.name ?? '?'} image={first?.image} className={cn('size-11 text-sm', className)} />
  return (
    <span aria-hidden className={cn('relative block size-11 shrink-0 text-[0.625rem]', className)}>
      <PlayerAvatar name={first!.name} image={first!.image} className="absolute top-0 left-0 size-[62%] ring-2 ring-void" />
      <PlayerAvatar
        name={second.name}
        image={second.image}
        className={cn('absolute size-[62%] ring-2 ring-void', third ? 'top-[12%] right-0' : 'right-0 bottom-0')}
      />
      {third ? (
        <PlayerAvatar name={third.name} image={third.image} className="absolute bottom-0 left-[14%] size-[62%] ring-2 ring-void" />
      ) : null}
    </span>
  )
}
