import { useHydrated } from './useClientValue'

/**
 * Formats as `toLocaleDateString` does, which builds a new formatter on every call, slow enough for a long list to feel
 * on a phone; each formatter here is built on first use instead, once the reader's timezone is settled. An unparseable
 * moment still reads "Invalid Date", where a formatter would throw.
 */
function formatter(...options: ConstructorParameters<typeof Intl.DateTimeFormat>) {
  let built: Intl.DateTimeFormat | undefined
  return readable((date) => (built ??= new Intl.DateTimeFormat(...options)).format(date))
}

function readable(format: (date: Date) => string) {
  return (at: string | number | Date) => {
    const date = new Date(at)
    return Number.isNaN(date.getTime()) ? 'Invalid Date' : format(date)
  }
}

const pad = (part: number) => String(part).padStart(2, '0')

/** The one date format every screen shows, so lists agree on how a moment reads. */
const dateOptions = { day: 'numeric', month: 'short', year: 'numeric' } as const
export const formatDate = formatter(undefined, dateOptions)

/** The one time-of-day format, for entries inside a single day's report. */
const timeOptions = { hour: '2-digit', minute: '2-digit' } as const
export const formatTime = formatter([], timeOptions)

const ago = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const UNITS = [
  ['minute', 60_000],
  ['hour', 3_600_000],
  ['day', 86_400_000],
] as const

/** How long ago a moment was, for activity that matters by recency; past a week it reads as a date. */
export function formatAgo(at: string | number | Date, now = Date.now()) {
  const elapsed = now - new Date(at).getTime()
  if (elapsed >= 7 * 86_400_000) return formatDate(at)
  if (elapsed < 60_000) return ago.format(0, 'second')
  const [unit, size] = UNITS.findLast(([, step]) => elapsed >= step)!
  return ago.format(-Math.round(elapsed / size), unit)
}

/** A calendar day such as `2026-10-03`, which names the same day in every timezone. */
const dayStart = (day: string) => `${day}T00:00:00Z`
const localDay = formatter(undefined, { ...dateOptions, timeZone: 'UTC' })

/**
 * The first frame is spelled out by hand rather than through `Intl`, whose output differs between engines (September
 * reads "Sept" or "Sep", and some put a narrow no-break space before "AM"), so the server's frame hydrates everywhere.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const utcDate = readable((date) => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`)
const utcTime = readable((date) => {
  const hour = date.getUTCHours()
  return `${pad(hour % 12 || 12)}:${pad(date.getUTCMinutes())} ${hour < 12 ? 'AM' : 'PM'}`
})

const utc = { date: utcDate, day: (day: string) => utcDate(dayStart(day)), time: utcTime }

const local = { date: formatDate, time: formatTime, day: (day: string) => localDay(dayStart(day)) }
/** Match the server's first frame, then show dates in the reader's timezone. */
export function useDateFormatting() {
  return useHydrated() ? local : utc
}

/** A date and time of day, such as "2 Nov 2026, 18:00". */
export function useMoment() {
  const { date, time } = useDateFormatting()
  return (at: number) => `${date(at)}, ${time(at)}`
}

/** A moment as a `datetime-local` field holds it, in the reader's own timezone. */
export const inputMoment = (at: number | null) => {
  if (at === null) return ''
  const date = new Date(at)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
export const momentFromInput = (text: string) => (text ? new Date(text).getTime() : null)
