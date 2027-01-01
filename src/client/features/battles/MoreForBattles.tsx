import { Link } from '@tanstack/react-router'
import { BookOpen, Download, EllipsisVertical, Swords } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { NewGameDialog } from '../groups/lazyNewGame'
import { ImportBattles } from './ImportBattles'

export function MoreForBattles() {
  const [importing, setImporting] = useState(false)
  const [starting, setStarting] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="More for battles" />}>
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* Where it stays for a player with no roster, whose page asks for one first. */}
          <DropdownMenuItem opens onClick={() => setStarting(true)}>
            <Swords /> New battle
          </DropdownMenuItem>
          <DropdownMenuItem opens onClick={() => setImporting(true)}>
            <Download /> Import battles
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link to="/battles/sample" />}>
            <BookOpen /> See a sample
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ImportBattles open={importing} onOpenChange={setImporting} />
      <NewGameDialog source="battles" open={starting} onClose={() => setStarting(false)} />
    </>
  )
}
