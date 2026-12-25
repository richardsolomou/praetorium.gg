/**
 * Passes each Cloudflare Email Routing message, untouched, to the server, which decides whether it joins a conversation; the
 * production setup is in `docs/deployment.md`.
 */

type IncomingEmail = {
  readonly to: string
  readonly raw: ReadableStream<Uint8Array>
  readonly rawSize: number
  setReject(reason: string): void
}

type Environment = {
  /** `https://praetorium.gg/api/support-email-replies` in production. */
  SUPPORT_EMAIL_ROUTE: string
  SUPPORT_EMAIL_WORKER_SECRET: string
}

/** `SUPPORT_EMAIL_MAX_BYTES` in `src/server/supportEmailReplies.ts`, which refuses anything bigger. */
const MAX_BYTES = 256 * 1024

// One reason for every refusal, so a bounce never says which check failed.
const REFUSAL = 'Praetorium could not add this email to your conversation. Answer it on your Support page at praetorium.gg instead.'

export default {
  async email(message: IncomingEmail, environment: Environment) {
    if (message.rawSize > MAX_BYTES) return message.setReject(REFUSAL)
    const response = await fetch(environment.SUPPORT_EMAIL_ROUTE, {
      method: 'POST',
      headers: {
        'content-type': 'message/rfc822',
        'x-praetorium-email-secret': environment.SUPPORT_EMAIL_WORKER_SECRET,
        'x-praetorium-email-to': message.to,
      },
      body: await new Response(message.raw).arrayBuffer(),
    })
    if (response.ok) return
    // A refusal bounces at once (a permanent 5xx); a throw makes Email Routing answer a temporary 4xx, so the sender's mail
    // server tries again.
    if (response.status === 403 || response.status === 404) return message.setReject(REFUSAL)
    // Invocation logs are off (see wrangler.jsonc), so this line, which names no address, is all Workers Logs keep.
    console.error(`Praetorium answered ${response.status}`)
    throw new Error(`Praetorium answered ${response.status}`)
  },
}
