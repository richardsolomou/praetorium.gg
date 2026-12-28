import { cn } from '@/lib/utils'
import { playerColour, sideColour } from '../../core/playerColours'
import { PlayerAvatar } from './PlayerAvatar'

type Person = { id: string; name: string; image?: string | null; colour?: string | null }

const tint = (person: Person) => sideColour(playerColour(person)).text

/** Up to three people overlapping in the space of one avatar, so a row for several lines up with a row for one. */
export function AvatarStack({ people, className }: { people: readonly Person[]; className?: string }) {
  const [first, second, third] = people
  if (!second)
    return (
      <PlayerAvatar
        name={first?.name ?? '?'}
        image={first?.image}
        tint={first && tint(first)}
        className={cn('size-11 text-sm', className)}
      />
    )
  return (
    <span aria-hidden className={cn('relative block size-11 shrink-0 text-[0.625rem]', className)}>
      <PlayerAvatar
        name={first!.name}
        image={first!.image}
        tint={tint(first!)}
        className="absolute top-0 left-0 size-[62%] ring-2 ring-void"
      />
      <PlayerAvatar
        name={second.name}
        image={second.image}
        tint={tint(second)}
        className={cn('absolute size-[62%] ring-2 ring-void', third ? 'top-[12%] right-0' : 'right-0 bottom-0')}
      />
      {third ? (
        <PlayerAvatar
          name={third.name}
          image={third.image}
          tint={tint(third)}
          className="absolute bottom-0 left-[14%] size-[62%] ring-2 ring-void"
        />
      ) : null}
    </span>
  )
}
