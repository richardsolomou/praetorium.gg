import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { checkGithubSponsorship } from '../../functions'
import { SPONSOR } from '../../projectLinks'
import { githubSponsorshipQuery, userProfileKey } from '../../queries'
import { Problem } from '../../components/Problem'
import { SupporterStatus } from './SupporterStatus'

const SPONSORSHIP_TEXT = {
  public: 'Public sponsor. Your profile shows the Supporter badge.',
  private: 'Private sponsor. Make your sponsorship public on GitHub to show the badge.',
  none: 'No active sponsorship found. Sponsors get a Supporter badge on their profile.',
}

/** GitHub sponsorship, beside the GitHub sign-in method. */
export function GithubSupporter() {
  const queryClient = useQueryClient()
  const { data: status } = useQuery(githubSponsorshipQuery())
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: githubSponsorshipQuery().queryKey }),
      queryClient.invalidateQueries({ queryKey: userProfileKey() }),
    ])
  }
  const check = useMutation({ mutationFn: () => checkGithubSponsorship(), onSuccess: refresh })
  if (!status?.available) return null
  const state = (status.linked && status.sponsorship) || 'none'
  const sponsorLink = (
    <a href={SPONSOR} className="text-info underline-offset-4 hover:underline" rel="noreferrer noopener" target="_blank">
      Sponsor Praetorium
    </a>
  )
  return (
    <SupporterStatus label="GitHub sponsorship" state={state}>
      <p data-github-supporter>{status.linked ? SPONSORSHIP_TEXT[state] : 'Link GitHub to check your sponsorship.'}</p>
      <div className="flex flex-wrap items-center gap-3">
        {status.linked ? (
          <Button variant="outline" size="sm" disabled={check.isPending} onClick={() => check.mutate()}>
            <RefreshCw className={check.isPending ? 'animate-spin' : ''} aria-hidden />
            <span>Check again</span>
          </Button>
        ) : null}
        {state === 'none' ? sponsorLink : null}
      </div>
      {check.error ? <Problem error={check.error} /> : null}
    </SupporterStatus>
  )
}
