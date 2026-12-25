import { useState } from 'react'
import { cn } from '@/lib/utils'

export function PlayerAvatar({ name, image, className = 'size-9' }: { name: string; image?: string | null; className?: string }) {
  // Remembers which picture failed, so a new picture gets its own attempt.
  const [brokenImage, setBrokenImage] = useState<string | null>(null)

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-raised font-bold text-bone/80 uppercase inset-ring-1 inset-ring-runner',
        className,
      )}
      aria-hidden
    >
      {image && image !== brokenImage ? (
        <img src={image} alt="" className="size-full object-cover" onError={() => setBrokenImage(image)} />
      ) : (
        // The first code point: half of one can't be sent as UTF-8, so the browser's first render would differ from the page.
        // Not the first grapheme, which a server and a browser with different Unicode data can split differently.
        <span>{Array.from(name.trim())[0] ?? '?'}</span>
      )}
    </span>
  )
}
