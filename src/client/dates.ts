import { useHydrated } from './useClientValue'

/**
 * `toLocaleDateString` builds a formatter on every call, slow enough to feel in a long list, so each is built once on
 * first use; an unparseable moment still reads "Invalid Date" rather than throwing.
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

const dateOptions = { day: 'numeric', month: 'short', year: 'numeric' } as const
export const formatDate = formatter(undefined, dateOptions)

const monthOptions = { month: 'long', year: 'numeric' } as const
const formatMonth = formatter(undefined, monthOptions)

const timeOptions = { hour: '2-digit', minute: '2-digit' } as const
const formatTime = formatter([], timeOptions)

const ago = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const WEEK = 7 * 86_400_000
const UNITS = [
  ['minute', 60_000],
  ['hour', 3_600_000],
  ['day', 86_400_000],
  ['week', WEEK],
  ['month', 30.44 * 86_400_000],
  ['year', 365.25 * 86_400_000],
] as const

/** Weeks and longer count only once whole, so a year and a half never reads as two years. */
export function formatAgo(at: string | number | Date, now = Date.now()) {
  const elapsed = now - new Date(at).getTime()
  if (Number.isNaN(elapsed)) return formatDate(at)
  if (elapsed < 60_000) return ago.format(0, 'second')
  const [unit, size] = UNITS.findLast(([, step]) => elapsed >= step)!
  const count = elapsed / size
  return ago.format(-(size < WEEK ? Math.round(count) : Math.floor(count)), unit)
}

/** A calendar day such as `2026-10-03`, which names the same day in every timezone. */
const dayStart = (day: string) => `${day}T00:00:00Z`
const localDay = formatter(undefined, { ...dateOptions, timeZone: 'UTC' })

/**
 * Spelled out rather than through `Intl`, whose output differs between engines (September reads "Sept" or "Sep"), so
 * the server's frame hydrates everywhere.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const utcDate = readable((date) => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`)
const utcTime = readable((date) => {
  const hour = date.getUTCHours()
  return `${pad(hour % 12 || 12)}:${pad(date.getUTCMinutes())} ${hour < 12 ? 'AM' : 'PM'}`
})

const utcMonth = formatter('en-GB', { ...monthOptions, timeZone: 'UTC' })

const utc = { date: utcDate, month: utcMonth, day: (day: string) => utcDate(dayStart(day)), time: utcTime }

const local = { date: formatDate, month: formatMonth, time: formatTime, day: (day: string) => localDay(dayStart(day)) }
/** The first frame matches the server's, and then dates show in the reader's timezone. */
export function useDateFormatting() {
  return useHydrated() ? local : utc
}

/** Such as "2 Nov 2026, 18:00". */
export function useMoment() {
  const { date, time } = useDateFormatting()
  return (at: string | number | Date) => `${date(at)}, ${time(at)}`
}

/** A moment as a `datetime-local` field holds it, in the reader's own timezone. */
export const inputMoment = (at: number | null) => {
  if (at === null) return ''
  const date = new Date(at)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
export const momentFromInput = (text: string) => (text ? new Date(text).getTime() : null)
