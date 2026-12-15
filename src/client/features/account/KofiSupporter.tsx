import { useQuery } from '@tanstack/react-query'
import { useDateFormatting } from '../../dates'
import { kofiSupportQuery } from '../../queries'

/**
 * Ko-fi support through the player's linked Discord account, under the Discord
 * sign-in method. Ko-fi sends each payment as it happens, so there is nothing to
 * refresh.
 */
export function KofiSupporter() {
  const { data: status } = useQuery(kofiSupportQuery())
  const { date } = useDateFormatting()
  if (!status?.available || !status.linked) return null
  const { support } = status
  return (
    <div data-kofi-supporter className="rounded-lg border border-edge bg-sunken px-3 py-2.5">
      <p className="min-w-0 text-xs text-dim">
        {!support
          ? 'No Ko-fi support found for this Discord account.'
          : support.public
            ? `Public Ko-fi supporter until ${date(support.expiresAt)}. Your profile shows the Supporter badge.`
            : 'Private Ko-fi support. Make your next Ko-fi payment public to show the badge.'}
      </p>
    </div>
  )
}
