import { useQuery } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { Bookmark } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { discoverListKey, type DiscoverList } from '../../../core/rosterTrending'
import { meQuery } from '../../queries'
import { useSavedLists } from '../../savedLists'

/**
 * Saves someone else's list under Saved without copying it, or removes it again; a visitor is led to sign in first, as a
 * favourite's heart leads them.
 */
export function SaveListToggle({ list, name }: { list: DiscoverList; name: string }) {
  const { data: me } = useQuery(meQuery())
  const { saved, unknown, pendingKey, toggle } = useSavedLists(Boolean(me))
  if (!me) return <SignInToSave name={name} />
  const key = discoverListKey(list)
  const on = saved.has(key)
  return (
    // Whether a list is saved is the player's own, so replay and autocapture leave it out wherever the button shows.
    <Button
      variant="ghost"
      size="sm"
      className="ph-no-capture"
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from Saved` : `Save ${name}`}
      disabled={unknown || pendingKey === key}
      onClick={() => toggle(list)}
    >
      <Bookmark className={on ? 'fill-parchment text-parchment' : undefined} /> {on ? 'Saved' : 'Save'}
    </Button>
  )
}

/** Only a visitor's button follows the address, so a signed-in page of lists does not redraw on every navigation. */
function SignInToSave({ name }: { name: string }) {
  const path = useRouterState({ select: (state) => state.location.href })
  return (
    <Link
      to="/sign-in"
      search={{ next: path }}
      rel="nofollow"
      className={buttonClass({ variant: 'ghost', size: 'sm' })}
      aria-label={`Sign in to save ${name}`}
    >
      <Bookmark /> Save
    </Link>
  )
}
