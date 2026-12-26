import { Camera } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { buttonClass } from './buttonClass'

/** Official model photos belong to Games Workshop, so this links to an image search rather than hosting any. */
export function modelPhotosUrl(name: string) {
  return `https://www.google.com/search?${new URLSearchParams({ q: `Warhammer 40k ${name} miniature`, udm: '2' })}`
}

export function ModelPhotosLink({ name }: { name: string }) {
  const label = `Model photos of ${name}, opens in a new tab`
  return (
    <Tooltip>
      <TooltipTrigger
        closeOnClick={false}
        render={
          <a
            data-slot="model-photos-link"
            href={modelPhotosUrl(name)}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={label}
            className={buttonClass({ variant: 'ghost', size: 'icon-sm' })}
          />
        }
      >
        <Camera />
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom">
        Model photos
      </TooltipContent>
    </Tooltip>
  )
}
