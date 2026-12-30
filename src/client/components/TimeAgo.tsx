import { formatAgo, useDateFormatting, useMoment } from '../dates'
import { useMinuteClock } from '../minuteClock'

/** How long ago as words, for a line that is one string; the server's frame says the date, as the reader's clock isn't known. */
export function useAgo() {
  const now = useMinuteClock()
  const { date } = useDateFormatting()
  return (at: string | number | Date) => (now === null ? date(at) : formatAgo(at, now))
}

/** How long ago something happened, with the exact moment on hover. */
export function TimeAgo({ at }: { at: string | number | Date }) {
  const ago = useAgo()
  const moment = useMoment()
  const exact = new Date(at)
  return (
    <time dateTime={Number.isNaN(exact.getTime()) ? undefined : exact.toISOString()} title={moment(at)}>
      {ago(at)}
    </time>
  )
}
