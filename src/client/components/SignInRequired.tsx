import { Link } from '@tanstack/react-router'
import { buttonClass } from './buttonClass'
import { LogIn } from 'lucide-react'
import { FullPageState } from './PageState'

/** `next` carries where they were going, so an invite link survives signing in. */
export function SignInRequired({ title, explanation, next }: { title: string; explanation: string; next?: string }) {
  return (
    <FullPageState
      title={title}
      explanation={explanation}
      icon={LogIn}
      action={
        <Link to="/sign-in" search={{ next }} className={buttonClass({ className: 'h-11 w-full text-base' })}>
          Sign in
        </Link>
      }
    />
  )
}
