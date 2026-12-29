import { useMutation } from '@tanstack/react-query'
import { type ReactNode, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { useStartBattle } from '../battles/useStartBattle'

const validScore = (text: string) => /^\d{1,3}$/.test(text)

export function EnterScoreDialog({
  title,
  description,
  names,
  save,
  onClose,
}: {
  title: string
  description: string
  names: [ReactNode, ReactNode]
  save: (vp: [number, number], missionPackId: string | null) => Promise<unknown>
  onClose: () => void
}) {
  const id = useId()
  const [scores, setScores] = useState(['', ''])
  const { defaultMissionPackId } = useStartBattle()
  const report = useMutation({
    mutationFn: async () => save([Number(scores[0]), Number(scores[1])], await defaultMissionPackId()),
    onSuccess: onClose,
  })
  return (
    <Dialog open onOpenChange={(open) => !open && !report.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {([0, 1] as const).map((at) => (
            <div key={at} className="space-y-1.5">
              <Label htmlFor={`${id}-${at}`}>{names[at]}</Label>
              <Input
                id={`${id}-${at}`}
                inputMode="numeric"
                value={scores[at]}
                onChange={(event) => setScores(scores.map((score, index) => (index === at ? event.target.value : score)))}
              />
            </div>
          ))}
          {report.error ? <Problem error={report.error} /> : null}
        </DialogBody>
        <DialogFooter>
          <Button disabled={report.isPending || !scores.every(validScore)} onClick={() => report.mutate()}>
            {report.isPending ? 'Saving…' : 'Save score'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
