import type { ComponentProps } from 'react'
import { ScrollArea as GeneratedScrollArea } from '@/components/ui/scroll-area'
import { fadeY } from '../scrollEdges'

const fadeViewport = (root: HTMLElement | null) => fadeY(root?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null)

export function ScrollArea(props: Omit<ComponentProps<typeof GeneratedScrollArea>, 'ref'>) {
  return <GeneratedScrollArea ref={fadeViewport} {...props} />
}
