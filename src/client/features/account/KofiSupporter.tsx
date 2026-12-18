import { useQuery } from '@tanstack/react-query'
import { useDateFormatting } from '../../dates'
import { KOFI } from '../../projectLinks'
import { kofiSupportQuery } from '../../queries'
import { SupporterStatus } from './SupporterStatus'

/**
 * Ko-fi support through the player's linked Discord account, beside the Discord
 * sign-in method. Ko-fi sends each payment as it happens, so there is nothing to
 * refresh.
 */
export function KofiSupporter() {
  const { data: status } = useQuery(kofiSupportQuery())
  const { date } = useDateFormatting()
  if (!status?.available || !status.linked) return null
  const { support } = status
  return (
    <SupporterStatus label="Ko-fi support" state={!support ? 'none' : support.public ? 'public' : 'private'}>
      <p data-kofi-supporter>
        {!support
          ? 'No Ko-fi support found for this Discord account.'
          : support.public
            ? `Public Ko-fi supporter until ${date(support.expiresAt)}. Your profile shows the Supporter badge.`
            : 'Private Ko-fi support. Make your next Ko-fi payment public to show the badge.'}
      </p>
      {!support ? (
        <a href={KOFI} className="text-info underline-offset-4 hover:underline" rel="noreferrer noopener" target="_blank">
          Support on Ko-fi
        </a>
      ) : null}
    </SupporterStatus>
  )
}
