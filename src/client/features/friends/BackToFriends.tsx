import { useQuery } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { meQuery } from '../../queries'
import { BackLink } from '../reference/BackLink'

/** Somebody signed out has no list to go back to. */
export function BackToFriends() {
  const { data: me } = useQuery(meQuery())
  const router = useRouter()
  if (!me) return null
  return (
    <BackLink
      to="/friends"
      onClick={(event) => {
        if (!router.history.location.state.fromFriends) return
        // Back to the list where it was left, rather than a new one from the top.
        event.preventDefault()
        router.history.back()
      }}
    >
      Friends
    </BackLink>
  )
}
