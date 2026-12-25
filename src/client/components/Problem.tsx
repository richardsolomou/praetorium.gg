import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { errorMessage } from '../queryClient'

export function Problem({ error, children, className }: { error?: unknown; children?: ReactNode; className?: string }) {
  return (
    <p role="alert" className={cn('text-sm text-destructive', className)}>
      {children ?? errorMessage(error)}
    </p>
  )
}
