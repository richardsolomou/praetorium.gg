import { boolean, timestamp } from 'drizzle-orm/pg-core'

export const date = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })
export const flag = (name: string) => boolean(name)
