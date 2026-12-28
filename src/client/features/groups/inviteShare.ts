import { useEffect } from 'react'
import { useShareLink } from '../../useShareLink'

type InviteFeedback = 'copied' | 'error' | 'shared' | null

export function inviteFeedbackText(feedback: Exclude<InviteFeedback, null>) {
  return feedback === 'shared' ? 'Invite shared.' : feedback === 'copied' ? 'Invite link copied.' : 'Could not share the invite. Try again.'
}

export function useInviteShare(path: string, name: string) {
  const link = useShareLink('group_invite_shared')
  const feedback: InviteFeedback = link.problem ? 'error' : link.shared
  const { reset } = link
  useEffect(() => {
    if (!feedback) return
    const timeout = window.setTimeout(reset, 4_000)
    return () => window.clearTimeout(timeout)
  }, [feedback, reset])
  return { feedback, share: () => link.share(`${window.location.origin}${path}`, name) }
}
