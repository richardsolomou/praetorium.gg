import { Button } from '@/components/ui/button'
import { PageState } from './PageState'

/** A section whose read failed, with a button that reads it again. */
export function LoadFailed({
  title,
  explanation,
  result,
}: {
  title: string
  explanation: string
  result: { refetch: () => unknown; isFetching: boolean }
}) {
  return (
    <PageState
      headingLevel={2}
      title={title}
      explanation={explanation}
      action={
        <Button variant="outline" onClick={() => void result.refetch()} disabled={result.isFetching}>
          Try again
        </Button>
      }
    />
  )
}
